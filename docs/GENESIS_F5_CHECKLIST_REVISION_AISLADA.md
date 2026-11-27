# F5 — checklist de revisión aislada (preparado el 20 noviembre 2026)

**Estado: preparado, NO ejecutado.** Todo lo de este documento que toca un entorno remoto es de **solo lectura hasta que Diego autorice un entorno de revisión aislado**.
Hoy no existe uno: el único proyecto Supabase de la cuenta es el que usa la beta. La propuesta SQL (revisión 5) sigue en `supabase/proposed-migrations/`, sin aprobar y sin aplicar en remoto; se instaló y probó solo en `genesis-a25`.
F5 sigue **pendiente de revisión aislada**. Leyenda de «Modo»: **L** lectura (permitida ahora), **A** requiere autorización explícita y un entorno aislado, **LAB** ya ejecutable en `genesis-a25`.

## 0. Qué commit se valida
- [ ] El commit candidato es el **HEAD de `integration/f5-2-a25` en el momento de publicarlo** (anotar `git rev-parse HEAD`). **No** es `origin/integration/f5-2-a25 = 136d47d` (anterior en 11+ commits).
- [ ] Antes de validar: `git status` limpio; `git diff --check` sin hallazgos nuevos; `npm run verify` con código 0 sobre ese commit.
- [ ] Confirmar que `supabase/migrations/` contiene las mismas 55 migraciones que el remoto y que la propuesta **no** está allí (`supabase/proposed-migrations/20261113120000_genesis_legacy_nutrition_coexistence_f5.sql`).
- [ ] Registrar el hash SHA-256 del archivo de la propuesta que se aplicará (para que lo revisado sea lo aplicado).

## 1. Destino: Supabase y Netlify (identificar antes de tocar nada)
**Supabase** (Modo L para identificar; A para crear)
- [ ] Listar proyectos y organizaciones: hoy hay 1 organización y **1 proyecto** (`Genesis Suite`, ref `kfcp…putm`, us-east-2, PG 17), el que usa la beta. **Ese no es un entorno de revisión.**
- [ ] El entorno de revisión debe ser un proyecto **nuevo** (otro ref, misma región y versión). Identificarlo por **tres fuentes** coincidentes: ref del proyecto, conexión usada (host) y URL pública/consola. El ref nuevo **debe diferir** de `kfcp…putm`.
- [ ] Sin ramas de base de datos (hoy 0); no usar ramas como sustituto sin evaluar su coste.
- [ ] No usar la cuenta maestra Super Admin ni datos reales en el entorno de revisión: solo cuentas ficticias.
**Netlify** (Modo L; el conector pide autenticación y no se listan variables secretas)
- [ ] Documentación y `netlify.toml`: producción = `main`; ramas con despliegue = solo `beta` (`docs/GENESIS_BETA_NETLIFY_STATUS.md`). Confirmar en el panel que **`integration/f5-2-a25` no genera despliegue**.
- [ ] Confirmar el proyecto Supabase que usan los contextos `main` y `beta` (el bundle público de la beta embebe un único ref: el de `Genesis Suite`). Falta saber qué usa `main` **[?]**. **Importa para D5:** `origin/main` (df96a09, 24 ago) todavía guarda y lee `athletes_profile.discipline_metrics` desde el navegador; si producción lo sirve contra el proyecto único, proteger esa columna lo rompería (propuesta F5.4 §14.4). Esta comprobación solo se puede hacer en el panel de Netlify (el conector de Netlify de esta sesión no está autorizado).
- [ ] No apuntar ningún contexto de Netlify al entorno de revisión sin autorización.

## 2. Preparación del entorno aislado (Modo A)
- [x] **P1 ejecutada el 20 nov 2026** (proyecto `genesis-f5-review`, referencia `tmavvpogmyhecocmhrtz`; evidencia en §11).
- [x] **P2 ejecutada el 20 nov 2026 por la vía de catálogo de solo lectura, SIN credencial** (§12). No se creó rol ni credencial. Un `pg_dump` completo del proyecto actual exigiría un acceso que no corresponde (§12.5).
- [x] En lugar de un volcado: **manifiestos de catálogo** (solo definiciones y hashes) fuera de Git, con su SHA-256 en §12.4. La fuente del esquema para reconstruir es el laboratorio `genesis-a25`, cuya equivalencia con el remoto se comprobó (§12.2); ver el plan en §13.
- [ ] Recrear lo que el volcado no cubre: trigger de `auth.users`, políticas de `storage`/`realtime`, publicaciones, buckets (`athlete_evidence`, etc.), registro de las 55 versiones de migración.
- [ ] Comprobar compatibilidad (no darla por supuesta): extensiones, roles `anon`/`authenticated`/`authenticator`/`service_role` con sus tiempos (3 s / 8 s / 8 s + 8 s), RLS activada en las mismas tablas, **54 políticas**, **20 disparadores**, 57 funciones definidoras.

## 3. Comparación de migraciones (Modo L en el remoto actual; A en el entorno nuevo)
- [ ] **Versiones y nombres:** `list_migrations` del remoto frente a `supabase/migrations/`: 55/55 (hecho el 14 y el 18 nov; repetir). La propuesta `20261113120000` debe ser **posterior** a la última remota (`20261031000001`); si apareciera una versión remota ≥ `20261113120000`, renombrar antes de adoptar.
- [ ] **Contenido (pendiente hasta hoy):** comparar, una a una, las 55 sentencias guardadas en `supabase_migrations.schema_migrations` con los archivos locales (normalizando finales de línea), por hash; registrar discrepancias. Los nombres iguales no prueban que el esquema sea el resultado de esos archivos.
- [ ] **Esquema:** ejecutar `tools/local-lab/a25/f5-catalog-fingerprint.sql` en el remoto (L) y en el entorno de revisión (A) y comparar. Diferencias ya conocidas y sin relevancia para la propuesta: cuerpo de 18 funciones y privilegios de 23 tablas del laboratorio (`docs/GENESIS_F5_ALIGNMENT.md` §3). Las del entorno de revisión deberían ser **cero**.
- [ ] **Esquemas no cubiertos por la huella:** `auth`, `storage`, `realtime`, Edge Functions y configuración de Auth: revisar aparte.

## 4. Precondiciones de la propuesta SQL (Modo A)
- [ ] Rol instalador = `postgres` del proyecto (no superusuario, `BYPASSRLS`, propietario de `athlete_programs` y `athletes_profile`, sin `FORCE RLS`). El bloque `DO` inicial aborta si no se cumple.
- [ ] Privilegios de tabla que usarán las funciones: `SELECT` en `athlete_programs`; `SELECT` y `UPDATE`/`DELETE` en `athletes_profile`.
- [ ] Privilegios del remoto **sin** `INSERT`/`UPDATE` de `authenticated`/`anon` sobre `athlete_programs` (la comprobación C13 debe dar `false` en los cuatro).
- [ ] No existen ya `trg_guard_athlete_legacy_nutrition`, `trg_lock_athlete_for_program` ni las dos funciones (hoy: 0 y 0 en el remoto, comprobado el 18 nov).
- [ ] **Referencia de integridad A** (antes): recuentos y sumas de comprobación de `athletes_profile` y `athlete_programs` (solo recuentos y hashes; sin datos personales) + huella de catálogo.
- [ ] Ventana sin tráfico, `lock_timeout`/`statement_timeout` acotados en la sesión instaladora, instantánea o respaldo del entorno de revisión.
- [ ] Aplicar en **una sola transacción** (`psql -1` o el flujo de migraciones) y solo en el entorno de revisión.

## 5. Pruebas de instalación y de comportamiento (Modo A; todas con cuentas ficticias)
**Instalación**
- [ ] Referencia **B** (justo después): mismos recuentos y hashes que A.
- [ ] `tools/local-lab/a25/f5-install-checks.sql` (solo lectura): en el laboratorio dio 26 `OK` + 1 `INFO`; en el entorno de revisión no debe haber `FALLA`.
- [ ] Huella de catálogo: **idéntica** a la de antes (excluye por nombre los 2 disparadores y las 2 funciones nuevas).
**Comportamiento** (mismos casos que `lab:a25:coex`, `coexrev`, `corr`, `install`)
- [ ] Con programa de nutrición, coach asignado y atleta reciben `GENESIS_NUTRITION_LEGACY_FROZEN` al cambiar `custom_macros`/`food_preferences`; **el Super Admin desde el navegador también** (no exento); `service_role`, `postgres` y `supabase_admin` exentos.
- [ ] Sin programa de nutrición: se puede guardar; programa solo de entrenamiento: se puede guardar.
- [ ] Fuera de READ COMMITTED: `GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED`; PostgREST siempre usa READ COMMITTED (comprobarlo en el remoto del entorno de revisión).
- [ ] Concurrencia (dos sesiones): escritura heredada primero → la activación espera; activación primero → la escritura se rechaza al reanudarse.
- [ ] Las alertas, herramientas y gráfica del coach siguen guardándose con programa de nutrición.
**Reversión**
- [ ] Opción «desactivar» (`alter table … disable trigger`) con `f5-reversal-checks.sql -v mode=disabled` y opción «completa» con `-v mode=full`; los datos no cambian en ninguna.
**Lectura efectiva y errores (comportamiento real del servidor)**
- [ ] Repetir `lab:a25:readerr` contra el entorno de revisión: JWT expirado → 401 `PGRST303`; firma inválida → 401 `PGRST301`; anónimo → 401 `42501`; atleta ajeno/coach no asignado/programa inexistente/cuenta suspendida → 400 `GENESIS_NUTRITION_PROGRAM_FORBIDDEN` (mismo código para todos los motivos). Comparar con lo observado en el laboratorio.

## 6. Vencimiento por consulta periódica, SIN eventos manuales
Objetivo: comprobar que la propia pantalla, quieta y visible, recibe el vencimiento con su consulta periódica de 5 min, sin `online`, `visibilitychange` ni «Actualizar». **No se promete una hora**: se registra lo observado.
- [ ] Escenario ficticio acotado: atleta con programa `BOTH` activo y una versión aprobada y seleccionada con las RPC reales; límite = `ends_at` del programa (instante exacto) o medianoche local de la zona de la versión (`ends_on` exclusivo). Preparar el límite para que caiga **después** de una consulta periódica y **antes** de la siguiente (con la pantalla montada en T0, las consultas ocurren en T0+5 min, T0+10 min…).
- [ ] Abrir la aplicación del entorno de revisión en **Chrome real, pestaña visible y en primer plano**; no tocar la página ni disparar eventos. Registrar de forma **pasiva** (pestaña Red de las herramientas del desarrollador, o `EXPIRY_NO_EVENTS=1` en el laboratorio) las respuestas que recibe la pantalla.
- [ ] Anotar: hora del límite; estado devuelto por el servidor antes/después (`EFFECTIVE` → `VERSION_EXPIRED` o `PROGRAM_EXPIRED`); hora de la primera respuesta vencida **recibida por la pantalla**; segundos entre el límite y lo mostrado; intervalo real entre consultas (≈300 s).
- [ ] Criterio: la pantalla muestra «La vigencia de la versión seleccionada terminó…» o «El periodo de tu programa terminó.» y deja de mostrar el plan como vigente **sin ningún evento manual**; el retraso respecto del límite debe ser **menor que un ciclo periódico más lo que tarde la respuesta**. Si no ocurre, registrar el motivo (pestaña oculta o en segundo plano, temporizador retrasado, error de red).
- [ ] Referencia local (laboratorio): ver «Resultado local» abajo.
- [ ] Complemento con eventos reales (cambio de pestaña, pérdida y recuperación de red) en un navegador real; hoy solo se simularon.

## 7. Registro de resultados de la revisión
- [ ] Una tabla por sección con: comando o consulta, fecha, entorno (ref enmascarado), resultado y quién lo ejecutó.
- [ ] Cualquier discrepancia se documenta sin corregir en el momento; la propuesta SQL **no** se mueve a `supabase/migrations/` hasta aprobarla.
- [ ] Al terminar: borrar el volcado de esquema, retirar credenciales temporales y decidir si se destruye el proyecto de revisión.

## Resultado local de la comprobación sin eventos manuales (referencia, `genesis-a25`, 20 noviembre 2026)
Comando: `EXPIRY_KIND=program EXPIRY_NO_EVENTS=1 npm run lab:a25:expiry` (run `xfd6186`, 5 PASS / 0 FAIL). Escenario ficticio: `ends_at` del programa fijado a ~400 s (preparado por SQL tras autorar y seleccionar la versión con las RPC reales); Chrome del laboratorio con la pestaña visible; **no se disparó ningún evento** (ni `online`, ni visibilidad, ni «Actualizar»).
| Dato | Valor observado |
|---|---|
| Límite (`ends_at`) | 03:46:18,5 UTC |
| Consultas propias de la pantalla | 03:39:46, 03:44:46 y 03:49:46 UTC: **300 s y 300 s** entre una y otra (temporizador periódico real) |
| Servidor antes / después | `EFFECTIVE` (03:39:46) → `PROGRAM_EXPIRED` (primera lectura directa 03:46:20,8, 2 s tras el límite) |
| Pantalla entre el límite y la siguiente consulta | Seguía mostrando «Plan vigente» y el título (desactualizada), «Actualizado a las 10:44 p.m.» |
| Primera respuesta vencida recibida por la propia pantalla | 03:49:46,7 UTC (`PROGRAM_EXPIRED`, 200) |
| Pantalla después | «El periodo de tu programa terminó.», sin plan vigente; **209 s tras el límite** |
Conclusión local: sin eventos, la pantalla recibió el vencimiento con su consulta periódica; el retraso (209 s) quedó por debajo de un ciclo de 300 s más el tiempo de respuesta, como pide el criterio, y **depende de dónde caiga el límite dentro del ciclo** (en el peor caso, cerca de 5 min). No es una garantía de tiempo. Sigue sin verificarse con eventos reales del navegador ni con otros navegadores.

## 8. Puntos exactos en los que se necesita autorización (separados)
Nada de lo siguiente se ha pedido ni ejecutado. Cada punto es una autorización **independiente**; una no implica la otra.
| Id | Qué se autoriza | Dónde ocurre exactamente | Qué NO incluye | Cómo se confirma |
|---|---|---|---|---|
| **P0** | Lectura del build de producción y del proyecto Supabase que usa. **Estado 20 nov: RESUELTO para el proyecto.** El enlace inmutable del despliegue `6a8cdd9651901500087ee208` (`main`, commit df96a09 según Diego) sirve el mismo `index-DOm1FK2C.js` que producción (mismo SHA-256) e incrusta el proyecto `kfcprkjhlcimdfcxputm` («Genesis Suite»); `beta` apunta al mismo. Fuente: descarga pública (solo el identificador). Pendiente solo si se quiere: configuración de contextos en el panel de Netlify (conector sin autorizar) | §1, tercer punto | Cambiar configuración o desplegar | Hecho; nada se escribe |
| **P1** | **Crear el proyecto Supabase de revisión** (coste, organización, región, nombre) | §2, primer punto: aquí se detiene el trabajo hasta tenerla | Credenciales de lectura, SQL, datos reales, cambios en el proyecto actual | Diego indica organización, región y tope de coste; se verifica el ref **por tres fuentes** antes de cualquier escritura (§1) |
| **P2** | **Una credencial de solo lectura** para el volcado del esquema del proyecto actual (`public`, `private`) | §2, segundo punto (volcado) | Escritura, volcado de datos, uso en pruebas, guardarla en Git o imprimirla | Credencial de alcance mínimo y vencimiento corto; se guarda fuera de Git, se registra el hash del volcado y se revoca/borra al terminar |
| **P3** | **Aplicar SQL en el entorno de revisión** (una autorización por archivo; **P3a** = A2, **P3b** = `20261113120000`, y después F6) | §4, último punto («aplicar en una sola transacción») | Aplicarlo en el proyecto actual o en cualquier otro; cambiar privilegios del remoto | Precondiciones de §4 cumplidas y referencias A/B; lista exacta de archivos autorizados |
| **P4** | Cualquier acción sobre el **proyecto actual** (migraciones, privilegios, Netlify, `push`) | Fuera de este checklist | — | Solo con instrucción explícita y específica de Diego; hoy: no |
Orden: P0 y P1 pueden pedirse primero; P2 solo cuando P1 exista y se vaya a comparar; P3 solo después de P1 y P2 y de comprobar las precondiciones.

## 9. Pruebas de D5 que se repiten en el entorno de revisión (cuando exista P1)
- [ ] `lab:a25:d5` (V0–V8) y `lab:a25:d5browser` (V9) pasan en `genesis-a25` (hecho el 20 nov: 59/0 y 7/0). En el entorno de revisión se repiten con el candidato **A2** tras tu decisión sobre 002B6.C.3.A y con autorización **P3** para ese SQL.
- [ ] **A2 ya autorizada como candidata y revisada: apta para revisión aislada (propuesta §14.7; `lab:a25:d5auth` 37/0).** Antes de aplicar A2 en cualquier lugar: comprobar `prosecdef` de `save_daily_discipline_checkin` y los privilegios de `daily_logs` del destino (remoto: `INVOKER`; `authenticated` = `SELECT/INSERT/UPDATE/DELETE`; `anon` ninguno, comprobado el 20 nov en solo lectura).
- [ ] No incluir `discipline_metrics` ni la propuesta de coexistencia `20261113120000` en el mismo cambio.

## 10. Siguiente encargo y autorización exacta (preparado el 20 nov 2026; no iniciado)
**Encargo:** «Crea el proyecto Supabase de revisión, compara migraciones y catálogo con el proyecto actual, aplica **únicamente** el SQL de A2 en ese proyecto y repite `lab:a25:d5`, `lab:a25:d5auth` y `lab:a25:d5browser` con el almacenamiento real; ejecuta el asesor de seguridad; informa. Sin tocar el proyecto actual ni Netlify.»
**Autorizaciones que necesito, por separado y con estas palabras mínimas:**
- [x] **P1 (EJECUTADA, §11):** «Autorizo crear **un** proyecto Supabase de revisión en la organización actual, región `us-east-2`, con coste máximo de <importe> y nombre <nombre>; se elimina al terminar solo si lo ordeno.»
- [ ] **P2:** «Autorizo **una** credencial de **solo lectura** para volcar el esquema `public` y `private` del proyecto actual; se guarda fuera de Git, no se imprime y se revoca al terminar.»
- [ ] **P3a:** «Autorizo aplicar en el proyecto de revisión (y solo en él) los tres comandos de A2: `ALTER FUNCTION … SECURITY DEFINER`, `REVOKE INSERT, UPDATE ON public.daily_logs FROM authenticated` y el `COMMENT`; sin cambiar el `search_path`.»
- Sin autorizar en este encargo: **P3b** (`20261113120000`), **P4** (cualquier acción en el proyecto actual, Netlify o `push`) y `discipline_metrics`.
Antes de P3a se redacta A2 como archivo de `supabase/proposed-migrations/` para que el SQL aplicado sea exactamente el revisado.

## 11. Registro de P1: proyecto Supabase de revisión creado (20 nov 2026)
Autorización recibida: un único proyecto `genesis-f5-review`, organización actual de Genesis Suite, región `us-east-2`, coste incremental máximo 0 USD.
| Dato | Valor | Fuente |
|---|---|---|
| Nombre | `genesis-f5-review` | `create_project` y `get_project` |
| Referencia / ID | `tmavvpogmyhecocmhrtz` | ídem |
| Organización | `Genesis Suite` (`bfifgyzejzxbwmbxsswl`), **la misma** que la del proyecto actual; única organización de la cuenta | `list_organizations`, `get_project` |
| Región | `us-east-2` | `get_project` |
| Estado | `ACTIVE_HEALTHY` desde la creación (`created_at` 2026-11-20T03:22:26Z); PostgreSQL 17.12 | `get_project`, `list_projects` |
| Plan y coste | Organización en plan **Free**; antes de crear había **1** proyecto activo y ningún proyecto con ese nombre; la creación **no pidió confirmación de coste** (cotizó 0 USD) | `get_organization`, `list_projects`, respuesta de `create_project` |
**Comprobaciones posteriores**
- La referencia es **distinta** de la del proyecto actual (`kfcprkjhlcimdfcxputm`).
- Ningún despliegue existente apunta al proyecto nuevo: los tres JavaScript publicados (producción, `beta` y el despliegue inmutable `6a8cdd96…`) incrustan solo `kfcprkjhlcimdfcxputm` y **no contienen** la referencia nueva; ningún archivo versionado del repositorio la contiene. No se cambió Netlify ni el proyecto actual.
- Observación: el archivo local `.env.local` (no versionado) apunta al proyecto **actual**; no se tocó. Cualquier prueba contra el proyecto de revisión debe pasar su URL por entorno de proceso, no editando ese archivo.
- No se volcó el esquema, no se copió ningún dato, no se aplicó SQL, no se generó ni leyó ninguna clave o contraseña del proyecto nuevo.
**Paso mínimo para P2:** autorizar **una** credencial de solo lectura **del proyecto actual** (`kfcprkjhlcimdfcxputm`) para volcar `public` y `private` (checklist §10, P2). El proyecto de revisión no necesita credencial para recibir A2: su aplicación es P3a. El proyecto queda **vacío** (sin esquema ni migraciones), de modo que antes de P3a habrá que reconstruir en él el esquema base según el checklist §2.

## 12. Registro de P2: comparación del proyecto actual (`kfcprkjhlcimdfcxputm`) — 20 nov 2026
Referencia confirmada antes de acceder (`list_projects`: «Genesis Suite», `kfcprkjhlcimdfcxputm`; el otro proyecto, `genesis-f5-review`, no se tocó para escritura). Acceso: **solo `SELECT` de catálogo y de `supabase_migrations.schema_migrations`** con la herramienta de solo lectura ya usada. Sin filas de datos de usuarios, sin secretos, sin credencial nueva, sin cambios.

### 12.1 Migraciones
| Comparación | Resultado | Confirmado | Afecta la reconstrucción | Evidencia que falta |
|---|---|---|---|---|
| Versión y nombre | **55/55 idénticos** (hoy, 3.ª repetición) | Sí | No | — |
| Contenido (texto guardado en `schema_migrations.statements` frente al archivo, normalizando espacios, `;` y comentarios) | **54/55 idénticos**; `20261007015633_genesis_training_execution_contract.sql` difiere en **1 carácter**: el archivo local empieza con **BOM UTF-8** (U+FEFF); lo aplicado no | Sí (diferencia carácter a carácter) | **Sí, menor:** al aplicar archivos hay que quitar el BOM (un cliente que no lo ignore fallaría en la primera sentencia) | — |
| **Las migraciones no crean el esquema base** | `git grep` no halla `create table` para **20 tablas** (`users_master`, `coaches_profile`, `athletes_profile`, `daily_logs`, `athlete_photos`, `chat_messages`, `system_notifications`, `profiles`, `athlete_daily_metrics`, `athlete_earned_badges`, `athlete_schedules`, `audit_logs`, `badges_dictionary`, `biomechanical_library`, `chat_groups`, `community_messages`, `global_announcements`, `admin_announcements`, `admin_requests`, `super_admin_settings`) ni para los **4 tipos enumerados** (`user_role`, `account_status`, `b2b_tier`, `b2c_tier`); la primera migración ya hace `alter table public.coaches_profile` | Sí | **BLOQUEA** reconstruir aplicando las 55 migraciones sobre un proyecto vacío: el esquema base previo **no está versionado** | Fuente del estado previo (no existe en Git); ver §13 (reconstrucción por estado) |

### 12.2 Catálogo relevante para A2 y esquema completo (`public` y `private`) frente a las migraciones y al laboratorio
Método: hashes por objeto (cuerpos de función, columnas, restricciones, índices, políticas, disparadores, privilegios, tipos) calculados igual en el remoto y en `genesis-a25`; los cuerpos de función además frente a la **última definición versionada** de cada una.
| Diferencia | Confirmada | Afecta la reconstrucción | Afecta a A2 | Evidencia que falta |
|---|---|---|---|---|
| **88 funciones** del remoto (57 `DEFINER`, 31 `INVOKER`): 84 tienen cuerpo idéntico a su última definición en las migraciones | Sí | No | No | — |
| 3 funciones difieren de su migración **solo en comentarios** (`can_read_coach_profile`, `can_read_user_master`, `guard_athlete_profile_authority`): iguales sin comentarios | Sí | No (la lógica coincide) | No | — |
| `public.complete_athlete_onboarding` (12 args) difiere de `…002b6a2b`: el remoto tiene **doble codificación UTF-8** en dos textos visibles de la notificación al coach (`Â¡Nuevo Atleta…`, `biometrÃ­a`); con esa corrupción reproducida el hash coincide. Además el texto guardado de la migración **sí** es correcto: lo aplicado no equivale a lo guardado | Sí | Menor: un volcado la reproduce tal cual; aplicar el archivo la dejaría correcta y distinta del remoto | No | Si el texto roto se corrige en el remoto es decisión aparte |
| **Cuerpos de las 88 funciones del laboratorio `genesis-a25` = remoto** (hash por función); solo sobran en el laboratorio `guard_athlete_legacy_nutrition` y `lock_athlete_for_program` (propuesta de coexistencia) | Sí | Habilita usar el laboratorio como fuente | No | — |
| Columnas, índices, políticas (54), enums, RLS, propietarios y extensiones: **idénticos** entre remoto y laboratorio | Sí | No | No | — |
| Restricciones: **199 en ambos**; 1 difiere solo en agrupación: `athlete_programs_duration_pair_chk` (el remoto agrupa `(duration_value >= 1 AND <= 1200) AND (unit = ANY …)`; el laboratorio no) — **equivalente lógico** | Sí (texto) | No (equivalente); se puede igualar si se exige hash idéntico | No | — |
| Disparadores: remoto 20, laboratorio 22 (los 2 extra son de la propuesta de coexistencia) | Sí | No | No | — |
| **Privilegios de tabla: 24 de 32 tablas difieren**: el laboratorio concede `ALL` a `anon` y `authenticated`; el remoto concede solo lo necesario (p. ej. `daily_logs`: `authenticated` = `SELECT/INSERT/UPDATE/DELETE`; `athletes_profile`: `SELECT/UPDATE`; varias sin ningún privilegio de `authenticated`) | Sí | **Sí:** el volcado del laboratorio no sirve para privilegios; hay que aplicar el manifiesto del remoto | Sí, solo para la comparación de V6 (ya documentado) | Lista de privilegios por **columna** y por función completa (los grupos están; falta la lista por función) |
| Privilegios de función: mismos 6 grupos de ACL (solo cambia el orden de los grantees); el laboratorio añade las 2 funciones de la propuesta | Sí | No | No | Lista por función para validar uno a uno |
| **Hallazgo lateral (seguridad, fuera de A2):** en el remoto `anon` tiene **todos** los privilegios de tabla en `admin_announcements` (RLS activada, **0 políticas** → sin acceso efectivo) y en `biomechanical_library` (RLS con una política de lectura pública `SELECT … true`; las escrituras no pasan por la RLS) | Sí | No | No | Decidir si se revocan (cambio remoto, no hecho) |

### 12.3 Dependencias de Auth, Storage y Realtime que hay que comprobar en el entorno aislado
| Dependencia | Remoto (solo lectura) | Qué falta comprobar en el proyecto de revisión |
|---|---|---|
| **Auth** | Disparador `on_genesis_auth_user_created` en `auth.users` → `private.handle_genesis_auth_signup`; las migraciones usan `auth.uid()` (81 veces), `auth.users` y `auth.sessions` | Que un `postgres` del proyecto nuevo pueda crear ese disparador; esquema de `auth.sessions`; **configuración de Auth** (registro abierto, confirmación de correo, caducidad del JWT, ganchos): no es SQL y no se vio |
| **Storage** | `storage.objects` con RLS y 4 políticas (`storage_athlete_evidence_insert_authenticated/select_authorized`, `storage_genesis_brand_assets_insert_authorized/select_authorized`) y 2 disparadores de sistema; **7 buckets**: `athlete_evidence` (privado, 10 MiB, `image/jpeg, png, webp, heic, heif`), `genesis_brand_assets` (**público**, 5 MiB, `jpeg, png, webp`), y `badges`, `coach_logos`, `evidencia`, `logos`, `progress_photos` (privados, sin límites) | El proyecto nuevo trae `storage.buckets` **vacío**: crear los 7 buckets con la misma configuración (metadatos, sin objetos) y las 4 políticas; probar `createSignedUrl` real (lo que el laboratorio no pudo) |
| **Realtime** | Publicación `supabase_realtime` con solo `public.system_notifications` y `public.chat_messages`; 2 políticas en `realtime.messages` (`genesis_chat_broadcast_guard`, `genesis_chat_broadcast_receive`); las migraciones usan `realtime.topic()`, `realtime.messages` y `realtime.broadcast_changes` | El proyecto nuevo trae la publicación **vacía**: añadir las 2 tablas y crear las 2 políticas |
| Extensiones y roles | `pg_stat_statements 1.11`, `pgcrypto 1.3`, `plpgsql`, `supabase_vault 0.3.1`, `uuid-ossp 1.1`; tiempos por rol `anon 3 s`, `authenticated 8 s`, `authenticator 8 s + 8 s`, `service_role` sin límite | Proyecto nuevo: mismas extensiones (`supabase_vault 0.3.2`: diferencia menor) y **mismos tiempos** (comprobado, solo lectura, 20 nov) |
| Estado inicial del proyecto de revisión (solo lectura, 20 nov) | — | **0 tablas** en `public`, sin esquema `private`, sin funciones, sin `supabase_migrations`, buckets vacíos, publicación vacía, sin disparador en `auth.users`, PostgreSQL 17.12 (el actual, 17.11) |

### 12.4 Manifiestos (fuera de Git, `C:\Users\diego\genesis-review-work\`; solo definiciones y hashes)
`remote_migration_hashes.txt` (c20ef8b0…), `remote_functions.txt` (2f5ac1bc…), `remote_catalog_a2.txt` (70b1be2f…), `remote_catalog_agg.txt` (c538dd8b…), `remote_extra_catalog.txt` (3c6650e5…), `remote_20261007015633_norm.txt` (21addf14…) y sus equivalentes `lab_*` y consultas `catalog_*.sql`. Primeros 8 caracteres del SHA-256 entre paréntesis. No contienen filas, correos, claves ni cadenas de conexión. Se borran al cerrar la revisión.

### 12.5 Por qué no se creó credencial (condición de parada de P2)
El catálogo de solo lectura bastó para la comparación y el plan. Un `pg_dump --schema-only` real del proyecto actual **no** sería un método de «lectura limitada»: necesita una conexión de base de datos con usuario y contraseña y toma bloqueos `ACCESS SHARE` sobre **todas** las tablas, lo que exige `SELECT` sobre las tablas con datos de usuarios (con RLS activada el rol vería 0 filas, pero el privilegio es de lectura de datos) o el rol administrador `postgres`. Ambas cosas están fuera de lo autorizado, por lo que no se creó ni se pidió nada. Si más adelante hiciera falta un volcado del remoto, el requisito exacto es: un rol temporal **sin** `BYPASSRLS`, con `USAGE` en `public` y `private` y `SELECT` en las tablas, o el rol `postgres`; y una cadena de conexión que nunca se imprime.

## 13. Plan de reconstrucción del esquema base en `tmavvpogmyhecocmhrtz` (propuesto; NO ejecutado)
**Enfoque: por estado, no por migraciones** (las migraciones no incluyen el esquema base, §12.1). La fuente es el esquema de `genesis-a25` (equivalente al remoto salvo lo listado en §12.2), y el resultado se comprueba contra los manifiestos del remoto.
| Paso | Qué se hace | Modo / autorización | Criterio de salida |
|---|---|---|---|
| 0 | Línea base del proyecto de revisión: vacío (hecho, §12.3) | L (hecho) | — |
| 1 | Fuente: `pg_dump --schema-only --no-owner --schema=public --schema=private` de **`genesis-a25`** (mi laboratorio), **sin** los 4 objetos de la propuesta de coexistencia (2 funciones, 2 disparadores) y **sin** los privilegios del volcado (`--no-privileges`); guardado fuera de Git con su hash | LAB (no toca el remoto) | Volcado sin objetos de coexistencia; hash registrado |
| 2 | Ajustes al volcado: quitar BOM si lo hubiera; igualar el paréntesis de `athlete_programs_duration_pair_chk` (opcional); decidir si `complete_athlete_onboarding` se reproduce con el texto corrupto del remoto o con el correcto | Decisión de Diego (punto menor) | Lista de ajustes aprobada |
| 3 | Aplicar en el proyecto de revisión, en este orden y por bloques: (a) `create schema private` y ACL del esquema; (b) 4 enums; (c) 32 tablas con PK/únicos/checks/FK en orden de dependencias; (d) índices; (e) funciones (`private` antes que `public`); (f) `enable row level security` y las 54 políticas; (g) 20 disparadores; (h) comentarios | **P3-base** (SQL en el proyecto de revisión; **distinta de P3a**) | Sin errores; manifiestos por clase iguales a los del remoto |
| 4 | Privilegios: aplicar los del remoto (`TBLACL` de 32 tablas, 6 grupos de ACL de función y ACL de esquema) **en lugar** de los del volcado; antes, extraer del remoto (solo lectura) la lista por función y por columna | L + **P3-base** | `PRIV` y `FNACL` por tabla/función = remoto |
| 5 | Objetos fuera de `public`/`private`: disparador en `auth.users`; 7 buckets (metadatos); 4 políticas de `storage.objects`; publicación `supabase_realtime` (2 tablas); 2 políticas de `realtime.messages` | **P3-base** | Manifiestos `AUTHTRG`, `BUCKET`, `STPOL`, `PUB`, `RTPOL` = remoto |
| 6 | Registro de migraciones: crear `supabase_migrations.schema_migrations` y registrar las **55** versiones y nombres como aplicadas (sin ejecutarlas), con el texto sin BOM | **P3-base** | 55/55 y hashes de contenido iguales |
| 7 | Verificación completa: repetir los manifiestos (13 clases de catálogo, 88 funciones, ACL y tiempos por rol) y compararlos con `remote_*`; las únicas diferencias admitidas se listan antes | L en el proyecto de revisión | Diferencias = lista admitida (`supabase_vault 0.3.2`, particiones `realtime.messages_*`) |
| 8 | Solo entonces: **P3a** (A2) y las pruebas `lab:a25:d5`, `lab:a25:d5auth`, `lab:a25:d5browser` con el almacenamiento real | **P3a** | Informe de la revisión aislada |
**Bloqueos para la revisión aislada, en orden:** (1) esquema base no versionado (resuelto por el enfoque por estado, falta ejecutarlo); (2) privilegios del laboratorio distintos del remoto (se aplican desde el manifiesto); (3) objetos de Auth, Storage y Realtime fuera de `public`/`private` que no vienen en el volcado (paso 5); (4) configuración de Auth no visible; (5) decisiones menores del paso 2.
**Siguiente autorización concreta:** **P3-base** — «Autorizo ejecutar el paso 3 al 6 en el proyecto `genesis-f5-review` (`tmavvpogmyhecocmhrtz`) y solo en él: aplicar el esquema de `public` y `private` desde el volcado de `genesis-a25` sin los objetos de coexistencia, los privilegios, buckets, políticas de storage y realtime y el registro de las 55 migraciones del remoto; sin datos, sin A2, sin la propuesta de coexistencia y sin tocar el proyecto actual ni Netlify.» Antes: tu respuesta sobre los puntos del paso 2.

## 14. Registro de P3-base (parcial) en `genesis-f5-review` — 20 nov 2026
**Estado: INTERRUMPIDO en el paso 3(e); no se completó.** Referencia verificada antes de escribir (`get_project`: `genesis-f5-review`, `tmavvpogmyhecocmhrtz`, ACTIVE_HEALTHY). Estado inicial confirmado vacío (0 relaciones/funciones en `public`, sin `private` ni `supabase_migrations`, 0 buckets, publicación vacía, 0 disparadores en `auth.users`, 0 usuarios, 0 enums). Proyecto actual `kfcprkjhlcimdfcxputm`, Netlify, `.env.local` y `discipline_metrics` no se tocaron.
- **Fuente:** volcado `pg_dump --schema-only --no-owner --no-privileges --schema=public --schema=private` de `genesis-a25` (sin filas), fuera de Git en `C:\Users\diego\genesis-review-work\` (`base_dump_raw.sql`, `base_dump_nocoex.sql`, trozos `chunks\c00..c08.sql`). Sin los 4 objetos de coexistencia: 88 funciones, 54 políticas, 32 tablas, 20 disparadores, 4 tipos (cifras = remoto). Se omitió `CREATE SCHEMA public` y su comentario (ya existen).
- **Aplicado (trozos 0 y 1, sin errores):** `create schema private`; 4 enums; **38 funciones de `private`** con sus comentarios (de `athlete_id_from_evidence_object_name` a `genesis_nutrition_select`).
- **No aplicado:** trozo 2 (de `genesis_nutrition_write` a `sync_coach_plan_fields`): la ejecución fue **rechazada por la herramienta** ("SQL execution was declined"); verificado después que no quedó nada de ese trozo (0 marcadores; 38 funciones en `private`, 4 enums). Trozos 3 a 8 (resto de funciones, 32 tablas, restricciones, índices, disparadores, RLS, políticas, comentarios), paso 4 (privilegios), 5 (Auth/Storage/Realtime) y 6 (registro de migraciones) **no iniciados**.
- **Decisiones registradas:** `complete_athlete_onboarding` se conserva **igual que producción** (con la doble codificación UTF-8; el laboratorio ya la tiene, hash idéntico): corrección separada pendiente, no se toca aquí. `athlete_programs_duration_pair_chk`: diferencia solo de paréntesis; se acepta (equivalente lógico, §12.2).
- **Atención para reanudar:** el proyecto contiene ahora 4 enums, el esquema `private` y 38 funciones; reanudar desde el trozo 2 (no recrear lo ya aplicado; no se reinicia ni se borra el proyecto). Los privilegios por defecto de Supabase concederán `ALL` a `anon`/`authenticated` en los objetos nuevos: el paso 4 debe revocarlos y aplicar el manifiesto del remoto.

### 14.1 Segundo intento del trozo 2 (20 nov 2026) — RECHAZADO de nuevo
Antes de enviar: referencia `tmavvpogmyhecocmhrtz` verificada (ACTIVE_HEALTHY); catálogo en el punto de §14 (38 funciones en `private`, 0 en `public`, 4 enums, 0 tablas, 0 buckets, 0 usuarios); `chunks\c02.sql` (SHA-256 `6a66d2917d2e…`) coincide con el volcado registrado (19 bloques, de `genesis_nutrition_write` a `sync_coach_plan_fields`). Se envió **sin modificar**, por el flujo normal de la herramienta.
Resultado: **`{"status":"declined","message":"SQL execution was declined."}`** (mensaje completo; sin razón explícita). Verificado en solo lectura después: sin cambios (38 funciones en `private`, 0 marcadores del trozo 2, 4 enums). No se dividió el trozo ni se cambió de canal. Último paso confirmado: trozos 0 y 1. Pendiente: trozos 2 a 8, pasos 4 a 6 y comparación final. Sin diferencias inesperadas nuevas: el único bloqueo es la aprobación de la ejecución.

### 14.2 Revisión (solo lectura) del historial de aprobaciones de los dos rechazos — 21 nov 2026 (UTC)
Fuente: registro local de la sesión de VS Code (no se consultó nada remoto).
| Intento | Hora (UTC) | Id. de la llamada | Id. de solicitud del clasificador | Resultado |
|---|---|---|---|---|
| 1 (trozo 2) | 2026-11-21 00:30:32 | `toolu_01PJEt5E…` | `72761eb3-b2ea-41c0-8883-f1214f462d95` | `declined` |
| 2 (trozo 2, sin modificar) | 2026-11-21 02:28:55 | `toolu_017Lq66k…` | `f1cf102a-8c7b-4057-a838-1c609031efe9` | `declined` |
- **Decisión manual:** **no aparece** ninguna en el registro de ninguno de los dos intentos.
- **Regla automática:** el permiso de Claude Code figura como `accept`, `source: config`, `reasonType: classifier` (aceptación automática por configuración), **igual** que en las llamadas que sí se aplicaron (trozos 0 y 1 y las lecturas); no hay diferencia en esa capa.
- **Origen del rechazo:** el resultado lo devuelve el propio servidor MCP de Supabase (v0.17.0): `structuredContent {status: "declined", message: "SQL execution was declined."}`. El registro **no contiene motivo**, regla ni identificador de la decisión del servidor; solo los ids anteriores.
- **Estado de la solicitud:** ambas **terminaron**; ninguna está pendiente, no hay nada que ver ni aprobar en VS Code.
- **Conclusión:** el historial no explica el rechazo. **P3-base queda PAUSADO en el trozo 2.** Proyecto de revisión sin cambios desde §14 (38 funciones en `private`, 4 enums); no se reinicia ni se borra.
- **Volcado guardado (fuera de Git, `C:\Users\diego\genesis-review-work\`; SHA-256 8 primeros caracteres de 16):** `base_dump_raw.sql` e25acd2f, `base_dump_nocoex.sql` 59288b36; trozos `chunks\c00`–`c08`: dc88509e, 002ee508, 6a66d291, c39cc739, 74f5ba2e, 079d35fd, b793e429, 12fd2c48, 086cc821.
- **Laboratorio:** `genesis-a25` apagado (0 contenedores a25; volúmenes conservados). El laboratorio histórico (`genesis-local-lab`) no se tocó y sigue como estaba.

### 14.3 Tercer intento del trozo 2 (21 nov 2026, UTC 02:45) — RECHAZADO; P3-base sigue pausado
Verificado antes de enviar: raíz, rama y HEAD `fce9357`, árbol limpio; referencia `tmavvpogmyhecocmhrtz` (ACTIVE_HEALTHY); catálogo = checkpoint (`private` existe, 38 funciones en `private`, 0 en `public`, 4 enums, 0 tablas, 0 buckets, 0 usuarios; trozo 2 no aplicado); hashes de `base_dump_*` y de los 9 trozos = §14.2. Revisión por sentencia de `c02.sql` (intacto, SHA-256 `6a66d291…`): **19 `CREATE FUNCTION` + 3 `SET`**; los `delete`/`insert`/`update` están solo dentro de cuerpos de función (no se ejecutan al instalar); sin `DROP`, `GRANT`, `TRUNCATE` ni `DO`.
Resultado: `{"status":"declined","message":"SQL execution was declined."}` (id. de llamada `toolu_01NUjekjaJEQvWwGdrp84rDd`, id. de clasificador `995f63b0-8bd0-4f5d-b244-06303b99bbd3`; permiso de Claude Code `accept/config/classifier`). **No apareció ningún formulario de confirmación** en esta sesión (no hubo pausa para respuesta). Sin reintento ni cambio de canal. Verificado en solo lectura después: sin cambios (38 funciones en `private`, 0 del trozo 2, 4 enums). Pendiente todo lo posterior (trozos 2 a 8, pasos 4 a 6, comparación final).


### 14.4 Revisión previa a reanudar (22 nov 2026, solo lectura) — P3-base sigue pausado; sin cuarto intento
Verificado: raíz y rama `integration/f5-2-a25`, HEAD `00f1524`, árbol solo con el cambio local del mapa maestro (preservado, fuera de los commits).
**Catálogo de `genesis-f5-review` (`tmavvpogmyhecocmhrtz`), consultas de solo lectura (`get_project` y un `select` de catálogo):** `ACTIVE_HEALTHY`, us-east-2, PG 17.12; `private` con **38 funciones** (última por nombre `genesis_nutrition_select`), **0 funciones y 0 tablas en `public`**, 4 enums, **0 marcadores del trozo 2** (`genesis_nutrition_write`, `sync_coach_plan_fields`), 0 buckets, 0 usuarios. Igual al checkpoint de §14.3: **último bloque aplicado = trozo 1**.
**Trozo 2 local:** `chunks\c02.sql` SHA-256 `6a66d2917d2e4422…` (coincide con §14.2), 19 `CREATE FUNCTION`. Archivos locales conservados.
**¿Puede el cliente presentar y responder la confirmación del MCP? No demostrado, y la evidencia indica que no en este tipo de sesión.**
- Las lecturas pasan sin confirmación (también hoy). El rechazo ocurre solo en la escritura: la herramienta de Supabase declara que las sentencias «pueden requerir confirmación del usuario»; el servidor responde `{"status":"declined","message":"SQL execution was declined."}` sin motivo.
- El diagnóstico registrado en esta sesión (registro de VS Code de los dos primeros intentos): el servidor emitió una solicitud MCP `elicitation/create` y el cliente corría en *print mode*, que no tiene interfaz para mostrar ni responder formularios; sin respuesta, el servidor devuelve `declined`. En el tercer intento no apareció formulario.
- Esta sesión es **no interactiva** (así lo declara el entorno): tampoco puede presentar un formulario. Demostrar lo contrario exigiría enviar una escritura, es decir, un cuarto intento. **No se hizo.**
**Consulta preparada para Supabase** (no enviada; se envía solo si lo autorizas): servidor MCP de Supabase v0.17.0 (conector «claude.ai Supabase»); proyecto `tmavvpogmyhecocmhrtz`; `execute_sql` con un bloque de 33 KB (19 `CREATE FUNCTION` + 3 `SET`, sin `DROP`/`GRANT`/`DO`) devuelve `declined` sin motivo, mientras las lecturas y los trozos 0 y 1 (también DDL de `CREATE FUNCTION`, aprobados) funcionan. Intentos (UTC): 1) 2026-11-21 00:30:32, llamada `toolu_01PJEt5E…`, clasificador `72761eb3-b2ea-41c0-8883-f1214f462d95`; 2) 2026-11-21 02:28:55, `toolu_017Lq66k…`, `f1cf102a-8c7b-4057-a838-1c609031efe9`; 3) 2026-11-21 ~02:45, `toolu_01NUjekjaJEQvWwGdrp84rDd`, `995f63b0-8bd0-4f5d-b244-06303b99bbd3`. Preguntas: ¿qué condición dispara la confirmación (tamaño, contenido, tipo de sentencia)?, ¿qué clientes pueden responderla?, ¿hay un modo admitido sin formulario (p. ej. `apply_migration`, que es la vía recomendada para DDL)? Sin credenciales ni datos personales en la consulta.
**Decisión recomendada para reanudar** (ninguna se ejecutó): (1) **A, preferida:** reanudar desde el trozo 2 en una sesión **interactiva** de Claude Code dentro de VS Code con el conector de Supabase conectado, presentando el formulario y esperando tu respuesta; condición de parada si el formulario no aparece. El primer envío que se autorice es exactamente `c02.sql` (SHA-256 `6a66d291…`) en `tmavvpogmyhecocmhrtz`. (2) **B:** si el formulario sigue sin aparecer, ejecutar los trozos 2 a 8 tú mismo en el editor SQL del proyecto de revisión (mismos archivos y hashes) y yo verifico cada uno en solo lectura. (3) **C:** probar `apply_migration` solo con otra autorización explícita. No se divide el trozo ni se cambia de canal sin ella.


### 14.5 Reanudación de P3-base por el SQL Editor (22 nov 2026) — checkpoint tras el trozo 2
Git: raíz `C:\Users\diego\genesis-suite`, rama `integration/f5-2-a25`, HEAD `cfa3536`; árbol con el cambio local del mapa maestro (preservado) y `.vscode/` sin seguimiento (ajeno, no se toca).
**Revalidación en solo lectura de `genesis-f5-review`** (`get_project` + consultas de catálogo): `ACTIVE_HEALTHY`; `private` con **57 funciones**, 0 en `public`, 0 tablas, 4 enums, 0 buckets, 0 usuarios, 0 disparadores de `public`. Coincide con la actualización de Codex: **c02.sql aplicado manualmente en el SQL Editor; último bloque confirmado = trozo 2.** No se reaplican c00 a c02.
**Comprobación de contenido de los 57 objetos contra el manifiesto de P2** (`remote_functions.txt`, 88 funciones; método `schema.nombre|nargs|left(md5(prosrc),10)|D/I`, agregado `md5` de las filas ordenadas bytewise; esperado para los trozos 0–2: 57 filas, `f97892c6…`):
- Con el cuerpo tal como está guardado: `aed6f8fe…` (**no coincide**).
- Quitando los CR (`chr(13)`) de los cuerpos: `f97892c6…` (**coincide**, 57/57).
- Causa comprobada: **19 funciones** (exactamente las del trozo 2) guardaron el cuerpo con CR (finales de línea CRLF) al pegarse en el editor; los archivos de `chunks\` tienen solo LF (SHA-256 idéntico antes y después de normalizar) y las 38 de los trozos 0–1, enviadas por el MCP, no tienen CR. Diferencia solo de espacio en blanco; no cambia el comportamiento, pero sí el hash de comparación con P2.
- Corrección (local, sin tocar los trozos): `C:\Users\diego\genesis-review-work\cr_normalize.sql` (SHA-256 `f056b2069eb21752…`), bloque `DO` idempotente que recrea con `CREATE OR REPLACE` (misma firma, propietario, ACL, comentario y atributos) solo las funciones cuyo cuerpo tiene CR, quitando únicamente el CR. Probado en `genesis-a25` con una función de prueba (CR presente → normalizada; ACL y comentario intactos; segunda ejecución: 0; función de prueba retirada). **Pendiente de tu ejecución en el SQL Editor al terminar los trozos de funciones (c05), antes de las tablas**, y se vuelve a comprobar `with_cr = 0` y el agregado de 88 funciones.
**Agregados esperados de funciones tras cada trozo** (quitando CR): c03 → 65 filas `cddd5344…`; c04 → 75 `770ba20a…`; c05 → 88 `9e937cd7…`.
**Trozos pendientes (archivos en `chunks\`, sin modificar):** c03 `c39cc739a2ea6338` (8 funciones y 4 comentarios), c04 `74f5ba2ed7c021c3` (10 funciones), c05 `079d35fd06e8327a` (13 funciones + 6 tablas), c06 `b793e4297df0cb21` (26 tablas, 20 `ALTER TABLE`, 25 comentarios), c07 `12fd2c48f6a1f5db` (36 índices, 87 `ALTER TABLE`, 20 disparadores, 14 políticas), c08 `086cc82166b37a65` (22 `ALTER TABLE` y 40 políticas). Revisión de sentencias: solo `CREATE FUNCTION`/`TABLE`/`INDEX`/`TRIGGER`/`POLICY`, `ALTER TABLE`, `COMMENT ON` y 3 `SET`; **sin** `DROP`, `TRUNCATE`, `DELETE`, `INSERT`, `GRANT`, `REVOKE`, `DO`, `COPY` ni `CREATE EXTENSION` en ningún trozo.
**Siguiente acción:** ejecutar `chunks\c03.sql` (ver el mensaje de entrega). Sin SQL remoto de escritura por mi parte.

### 14.6 Reanudación de la candidata consolidada (27 noviembre 2026)

- Candidata de código: `71b1b69`, rama `consolidacion/genesis-2026-11-27`. Destino de las escrituras: `genesis-f5-review` (`tmavvpogmyhecocmhrtz`). El proyecto de producción solo se consultó para comparar metadatos de catálogo y el registro de migraciones.
- c00–c05 ya estaban aplicados. Se normalizaron 50 cuerpos con CR usando `SET LOCAL check_function_bodies = false` porque aún faltaban tablas. Resultado: 88/88 cuerpos iguales al manifiesto y 0 con CR. Se aplicaron los bloques íntegros c06–c08. Quedaron 32 tablas, 54 políticas y 20 disparadores de aplicación.
- Se reprodujeron los permisos de objetos y columna, el disparador de Auth, 7 buckets vacíos, 6 políticas de Storage y Realtime y 2 tablas en la publicación. El registro tiene 55/55 entradas históricas con versión, nombre y hash del texto coincidentes y dos entradas adicionales que documentan la instalación del entorno de revisión.
- Catálogo comparado con producción: 10 de 14 grupos coinciden. Diferencias: agrupación equivalente de la restricción de duración, versión de Vault, orden de las dos tablas en la publicación y RLS activa adicional en `private.coach_invite_registry`. Se conserva esa protección; falta cubrir el registro de invitaciones en la prueba autenticada.
- Funciones `genesis-athlete-boundary` y `genesis-account-lifecycle` desplegadas desde la candidata, con verificación JWT activa. Ambas responden 401 a peticiones anónimas, al igual que las lecturas anónimas de perfiles, sesiones y notificaciones. No hay usuarios de prueba aún.
- Paquete en `.lab/revision-dist`: compilado para Supabase de revisión, con «Seguimiento» y service worker, sin referencia al proyecto de producción. Falta un Deploy Preview aislado en Netlify y la prueba autenticada de dos perfiles. Variantes nuevas de esquema, P3a y activación del push quedan fuera de la restauración base. La promoción a `main` sigue pendiente.

### 14.7 Borrador en Netlify y prueba de acceso (27 noviembre 2026)

- Despliegue manual de borrador `6b09f19ae1ba30d983637361` del proyecto `genesis-os-pro`. Se subió el paquete de `71b1b69` preparado para `genesis-f5-review`; las diferencias hasta `6c0e818` son documentales. La ruta `/coach` devuelve 200, el service worker se sirve como JavaScript y el paquete carece de referencia al Supabase de producción.
- Prueba autenticada con cuentas sintéticas en el entorno aislado: entrenador abre Seguimiento, llega al informe del atleta vinculado y lee el mensaje de prueba desde la campana; atleta inicia sesión y llega a su recorrido. La primera comprobación del aviso buscó el título del fixture; la interfaz renderiza el tipo y el mensaje. El segundo intento comprobó el mensaje visible y pasó. Las cuentas sintéticas permanecen en revisión.
- Aceptación pendiente: alta completa del atleta desde la interfaz, asignación, sesión y revisión como recorrido continuo, y entrega push en dispositivo. Producción seguía en el despliegue `6a8cdd9651901500087ee208`; `main` no se promovió.

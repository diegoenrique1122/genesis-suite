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
- [ ] **Autorización P2** (credencial de lectura): distinta de P1; ver §8 y §10. Sin ella no se vuelca el esquema.
- [ ] Volcado de solo esquema (`public`, `private`) con privilegios y sin propietarios; guardado fuera de Git; registrar su hash; borrarlo al terminar (`docs/GENESIS_F5_REMOTE_AUDIT.md` §4–§5).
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

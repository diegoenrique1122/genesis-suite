# F5 — auditoría de solo lectura del proyecto remoto y preparación del entorno aislado

Fecha: 14 noviembre 2026. Alcance autorizado: lectura de metadatos y del esquema, **sin datos**. Lo ejecutado contra el remoto fue
únicamente: listar proyectos/organizaciones/ramas/extensiones/migraciones y consultas `select` sobre el catálogo del sistema. No se
creó ni modificó nada, no se aplicó la propuesta, no se hizo `db push`, ni se abrió ninguna conexión con credenciales. Este documento
no contiene credenciales, claves, cadenas de conexión, correos ni datos personales. El *ref* se muestra enmascarado (`kfcp…putm`).

Leyenda: **[V]** verificado ahora; **[S]** supuesto; **[?]** falta dato.

## 1. Identificación del proyecto destino (antes de conectar)
- **[V]** La cuenta accesible por el conector de Supabase tiene **1 organización** (`Genesis Suite`) y **1 proyecto**: `Genesis Suite`,
  ref `kfcp…putm`, región us-east-2, estado ACTIVE_HEALTHY, PostgreSQL 17.11.
- **[V]** El enlace del CLI de este repositorio (`supabase/.temp/project-ref`, ignorado por git) coincide con ese ref (comparación booleana, no se imprimió).
- **[V]** Ramas de desarrollo de base de datos: ninguna.
- No existe ningún otro proyecto en la cuenta: no hay entorno de revisión separado ya creado.

## 2. Migraciones locales vs remotas, una por una
- **[V]** Remoto: 55 migraciones, versión mínima `20260823170559`, máxima `20261031000001`. Local: 55 archivos en `supabase/migrations/`.
- **[V]** Comparación completa por **versión y nombre**: 55 de 55 coinciden, sin faltantes ni extras, y en el mismo orden. La propuesta
  (`20261113120000`) es posterior a todas. Esto cierra el punto 6 del ajuste anterior para el nombre de archivo: no hay versiones
  remotas posteriores que lo desordenen. El nombre definitivo solo requiere volver a comprobar el historial el día de adoptarla.
- **[?]** Límite: la lectura solo da versión y nombre. **No se comparó el contenido** de cada migración remota con el archivo local
  (el remoto guarda las sentencias; no se leyeron para no volcar definiciones en esta sesión). Que coincidan nombres no prueba que el esquema
  actual sea el resultado exacto de esos archivos: ya se vio que un esquema base previo falta en el repositorio.

## 3. Hechos del remoto que sustituyen a supuestos anteriores
| Tema | Remoto **[V]** | Laboratorio local | Consecuencia |
|---|---|---|---|
| Aislamiento de la sesión | `postgres` en READ COMMITTED | READ COMMITTED | confirma lo de ChatGPT |
| Rol `postgres` | no superusuario, `BYPASSRLS`, `CREATEROLE` | igual | la precondición de la revisión 5 se cumple con `postgres` |
| Propietario de funciones/tablas de `public` y `private` | todas de `postgres` (0 excepciones) | `postgres` | las funciones nuevas serían de `postgres` |
| Privilegios de escritura de `authenticated`/`anon` sobre `athlete_programs` | **ninguno** (INSERT y UPDATE denegados); solo política SELECT | **sí los tenían** | el laboratorio estaba más permisivo que el remoto; la migración 002b6d se cumple en el remoto. La RLS ya no es la única barrera allí |
| `authenticated` sobre `athletes_profile` | UPDATE sí, INSERT no | — | coincide con la ruta del navegador |
| `USAGE` de `authenticated` sobre el esquema `private` | sí | sí | histórico, sin cambio |
| Tiempos máximos | `authenticated` `statement_timeout=8s`; `authenticator` `statement_timeout=8s` y `lock_timeout=8s`; `anon` 3s | iguales | cierra el [?] anterior: una espera de bloqueo mayor de 8 s fallaría por tiempo |
| Triggers en `athletes_profile` | `trg_guard_athlete_profile_authority` y `trg_validate_athlete_domain_authority`; **ninguno de la propuesta** | + los de la propuesta | la propuesta no está aplicada en el remoto |
| RPC de activación | `genesis_coach_activate_athlete_program`: propietario `postgres`, definidora, `search_path` vacío, EXECUTE a `authenticated` | igual | coincide |
| Tipo `b2b_tier` | `IGNICION, EVOLUCION, ELITE` | igual | — |

## 4. Volcado de solo esquema: evaluación (no ejecutado)
**No se hizo ningún volcado.** El conector da metadatos, no `pg_dump`; un volcado exige una conexión con credenciales (CLI vinculado o
cadena de conexión) que no se usó ni se pidió. Se evaluó qué incluiría y qué no.

**Qué contendría un `pg_dump --schema-only --schema=public --schema=private`** (cifras del catálogo remoto, [V]):
- `public`: 31 tablas, 29 funciones; `private`: 1 tabla, 59 funciones; **57 funciones SECURITY DEFINER** en total.
- 54 políticas RLS, 20 triggers, 4 tipos enumerados, 0 vistas, índices y restricciones.
- Privilegios (GRANT/REVOKE): **conservarlos** (no usar `--no-privileges`), porque su fidelidad es justo lo que el laboratorio local falseó.
- Propietarios: todo es de `postgres`. Con `--no-owner` los objetos quedan a nombre del rol que restaura; restaurar como `postgres` del proyecto nuevo reproduce lo que hay.
- Las ACL por defecto (24 entradas) no van en el volcado por esquema: el proyecto nuevo trae las suyas.

**Dependencias que el volcado por esquemas NO cubre y hay que preparar aparte:**
1. **5 claves foráneas hacia `auth.users`**: el esquema `auth` debe existir (lo crea el proyecto nuevo) antes de restaurar.
2. **1 trigger sobre `auth.users`** (`on_genesis_auth_user_created`): pertenece a una tabla de `auth`; hay que recrearlo (en el volcado de `public` no entra).
3. **6 políticas sobre `storage.objects` y `realtime.messages`**, y **2 publicaciones** (`supabase_realtime`, `supabase_realtime_messages_publication`): viven en esquemas del proveedor.
4. **Buckets de Storage**: son filas (configuración), no esquema; las políticas dependen de ellos. Hay que recrearlos a partir del código/migraciones, no copiando datos.
5. **Configuración de Auth** (proveedores, registro, plantillas, hooks) y **Edge Functions** (4 en `supabase/functions/`): no están en la base de datos.
6. **Historial de migraciones** (`supabase_migrations.schema_migrations`): el volcado de esquema no lo trae; en el proyecto nuevo hay que registrar las 55 versiones con sus nombres para que coincidan con el repositorio. Solo se haría en el proyecto aislado.
7. **Extensiones**: instaladas en el remoto solo `pgcrypto`, `uuid-ossp`, `pg_stat_statements`, `supabase_vault` y `plpgsql`; un proyecto nuevo las trae. Ninguna función de `public`/`private` referencia `cron.`, `net.http` ni `vault.` ([V], 0 coincidencias). 6 *event triggers* del proveedor: no copiar.

**Qué es sensible:** el esquema revela definiciones de seguridad (políticas, 57 funciones definidoras, nombres de tablas y RPC). Protección:
guardarlo fuera de Git y fuera de la carpeta del repositorio (o dentro de `.lab/`, que está ignorada), con acceso solo del operador, en un
disco cifrado; nunca subirlo a GitHub, adjuntarlo a conversaciones ni a ZIP; registrar solo su hash SHA-256 y fecha; borrarlo al terminar
la revisión. Sin datos de usuarios (por eso `--schema-only`), pero comprobar que no incluye secretos (`grep` de patrones de claves antes de moverlo).

## 5. Procedimiento propuesto para el entorno aislado con ese esquema (no ejecutado)
Bloqueos antes de empezar: **crear un proyecto remoto nuevo** (coste y autorización explícita; hoy no se permite), y una **credencial de lectura** para el volcado.
1. Crear un proyecto Supabase nuevo (misma región y PostgreSQL 17) con nombre inequívoco de revisión; anotar su ref; el ref nuevo **debe diferir** de `kfcp…putm`.
2. Identificación por tres fuentes (plan §4.3) apuntando al proyecto NUEVO, antes de cargar nada.
3. Volcado: `pg_dump --schema-only --no-owner --schema=public --schema=private` del proyecto actual (solo lectura), a una ruta protegida. Revisar el archivo: quitar `CREATE SCHEMA public`/comentarios del esquema si el nuevo ya los trae (como hace `lab:a25:up`) y confirmar que no hay datos.
4. En el proyecto nuevo, **como `postgres`**: cargar el esquema; después recrear el trigger de `auth.users`, políticas de `storage.objects`/`realtime.messages` y publicaciones (se leen de las migraciones del repositorio, no del volcado); crear los buckets; registrar las 55 versiones en el historial.
5. Comprobaciones de compatibilidad: extensiones presentes; roles `anon`, `authenticated`, `service_role`, `authenticator` con la misma configuración (`statement_timeout`, `lock_timeout`); RLS activada en las mismas tablas (comparar `relrowsecurity` y número de políticas: 54); privilegios de `athlete_programs` iguales a los del remoto (INSERT/UPDATE denegados a `authenticated`/`anon`); propietarios `postgres`; mismas 57 funciones definidoras; 55 versiones de migración iguales a las del remoto.
6. Solo entonces, el procedimiento del plan §4.5–§4.8 (referencias A/B/C/D, instalación con `psql` explícito, `f5-install-checks.sql`, comportamiento con cuentas ficticias, reversión en dos opciones).
Nada de esto se ha probado en un proyecto remoto; la portabilidad del volcado **no** se da por supuesta: cada punto del 4 y 5 es una comprobación a ejecutar.

## 6. A qué base apunta la beta de Netlify
- **[V]** La beta documentada es `https://beta--genesis-os-pro.netlify.app/` (aparece en la documentación del repositorio).
- **[V]** Se descargó la página pública y su bundle principal (contenido público por diseño) y se buscó el host de Supabase embebido: contiene
  **un único** ref de Supabase y es el de `Genesis Suite` (`kfcp…putm`). No se imprimieron claves ni el contenido del bundle.
- **Conclusión [V]:** la beta apunta al único proyecto existente de la cuenta, que es el mismo que el de ChatGPT reportó. **Hoy no hay una base
  separada para la beta**: usarla como «entorno de revisión» sería usar ese proyecto real.
- **[?] Falta para cerrarlo:** (a) si el sitio de producción (rama `main`) usa ese mismo proyecto u otro en una cuenta no accesible desde este conector;
  (b) la variable `VITE_SUPABASE_URL` por contexto de despliegue en Netlify. No se consultó Netlify: su conector pide autenticación y no se
  listan variables secretas. Lo mínimo necesario es que quien administra el sitio confirme, sin copiar claves, el ref que usa cada contexto (`main` y `beta`).

## 7. Qué cambia en el plan
Ver `docs/GENESIS_F5_REVIEW_ENV_PLAN.md` §4.11. En resumen: el entorno aislado remoto sigue sin existir; la vía B (volcado de solo esquema) está
evaluada y autorizada pero bloqueada por la creación de un proyecto nuevo y una credencial de lectura; el laboratorio local queda más permisivo
que el remoto en `athlete_programs` y eso debe corregirse en el laboratorio o anotarse en cada prueba.

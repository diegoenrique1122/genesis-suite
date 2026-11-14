# F5 — plan para probar la propuesta en un entorno de revisión aislado

Fecha: 14 noviembre 2026. Estado: **plan para revisión; nada de esto se ha ejecutado fuera del laboratorio local `genesis-a25`.**
La propuesta (`supabase/proposed-migrations/20261113120000_genesis_legacy_nutrition_coexistence_f5.sql`, revisión 5) sigue sin
moverse a `supabase/migrations/` y sin aplicarse en ningún remoto. F5 NO está cerrada.

Leyenda: **[V]** verificado en el laboratorio local (PostgreSQL 17.6, Supabase CLI local); **[S]** supuesto, no verificado
fuera del laboratorio; **[?]** dato que hay que obtener del entorno real antes de decidir.

## 1. Rutas reales que escriben `athlete_programs`, `custom_macros` y `food_preferences`

Búsqueda en `src/`, `supabase/migrations/` y `supabase/functions/` (HEAD de esta revisión). **[V]**

| Destino | Ruta | Contexto | ¿Confianza? | Qué pasa con la propuesta |
|---|---|---|---|---|
| `athlete_programs` INSERT | RPC `public.genesis_coach_activate_athlete_program` (migración 002b6d), la llama `ClientProfile.jsx` con la sesión del coach | SECURITY DEFINER, propietario `postgres` [V lab], `search_path=''`, EXECUTE solo a `authenticated` | Sí: el cuerpo valida rol, coach asignado, plan y duración; escribe como propietario | El disparador `trg_lock_athlete_for_program` toma `FOR SHARE` sobre la fila del atleta (la RPC ya hacía `FOR UPDATE`) |
| `athlete_programs` INSERT/UPDATE/DELETE directo | Ninguna en la app. La tabla solo tiene la política `SELECT` | `authenticated` | No | RLS rechaza el INSERT y deja el UPDATE/DELETE en 0 filas [V lab, F5I-09]. Ojo: en el laboratorio `authenticated` y `anon` conservan privilegios de tabla de escritura (la migración 002b6d dejaba solo SELECT); solo la RLS los frena [V lab]. **[?]** comprobarlo en el entorno de revisión (comprobación C13) |
| `athlete_programs` por otras migraciones | A2.3 (`...selection_a23.sql:34`) solo hace `select … for update` | definidora | Sí | Sin escritura |
| `athletes_profile.custom_macros` / `food_preferences` | `ElArquitecto.jsx` (reinicio de laboratorio y generación de dieta del atleta ELITE), `ClientProfile.jsx` (`handleSaveNutritionOverride`, coach) | PostgREST con la sesión del usuario, rol `authenticated`, READ COMMITTED [V lab] | **No** | Aquí actúa `trg_guard_athlete_legacy_nutrition`: FROZEN si hay programa NUTRITION/BOTH |
| Esas mismas columnas desde SQL/funciones | Ninguna migración ni función definidora las escribe (la única mención es la guarda de IGNICION en `guard_athlete_profile_authority`, que las compara). Edge Functions: `generate-athlete-analysis` solo escribe `ai_diagnosis` con `service_role` | `service_role` | Sí | Exentas (`postgres`, `service_role`, `supabase_admin`) |
| Otras escrituras de `athletes_profile` | RPC de onboarding/disciplina/programa (002a, 002b1, 002b4b1, 002b5a2b2a, 002b6a2a/b, 002b6d), edge function | definidoras / `service_role` | Sí | `trg_guard_athlete_legacy_nutrition` es `UPDATE OF custom_macros, food_preferences` y no se dispara si no se nombran esas columnas |

Matiz de confianza: la guarda existente `guard_athlete_profile_authority` decide por `current_user` (dentro de una función
definidora es el propietario, así que las RPC pasan). La guarda nueva decide por el rol de sesión (`SET ROLE` vigente o
`session_user`) porque es definidora: una función definidora futura que escriba esas columnas se trataría como su llamante. **[V]**

## 2. Propietario efectivo, RLS, `search_path` y EXECUTE (punto 1 de la tarea)

Observado en el laboratorio: las dos funciones nuevas quedan con propietario `postgres`, que no es superusuario pero sí
`BYPASSRLS` (`postgres`: rolsuper=f, rolbypassrls=t; `supabase_admin`: ambos t). **[V lab]** Que en Supabase alojado ocurra lo
mismo es **[S]** hasta ejecutar la comprobación en el entorno de revisión. No se asume que el instalador sea `postgres`.

Hallazgo con consecuencias (F5I-07, observado): si el propietario de las funciones NO ignora RLS (aquí, un rol sin
`BYPASSRLS` que no es dueño de las tablas, con SELECT concedido), la guarda **falla en abierto**: el coach asignado y el atleta
escribieron `custom_macros`/`food_preferences` con un programa de nutrición activo y las escrituras se guardaron. No se
investigó la causa exacta, solo se observó el resultado. Por eso la revisión 5 añade una **precondición al principio de la
migración** que la aborta, sin cambiar nada, si el rol instalador no es superusuario, ni `BYPASSRLS`, ni propietario de las dos
tablas sin `FORCE ROW LEVEL SECURITY`, o si no tiene SELECT en `athlete_programs` y SELECT + UPDATE/DELETE en `athletes_profile`.

Pruebas en el laboratorio (`npm run lab:a25:install`, 31/31): [V lab]
- instalación como `postgres`: precondición pasa y 27 comprobaciones de solo lectura salen (26 OK y 1 informativa);
- instalador sin privilegios de tabla → `GENESIS_F5_PRECONDITION` (privilegios) y no queda ningún objeto;
- instalador con privilegios pero sin RLS → `GENESIS_F5_PRECONDITION` (no ignora RLS) y no queda ningún objeto;
- instalador distinto de `postgres` con `BYPASSRLS` (rol ficticio): instala, es el propietario y todo funciona (FROZEN con programa,
  guardado sin programa, la función de trigger no es invocable por `authenticated`);
- propietario cambiado a mano a un rol sin RLS: la comprobación C03 lo marca como FALLA (y se registra el fallo en abierto);
- reversión completa y retirada de los roles de prueba.

Comprobaciones de solo lectura: `tools/local-lab/a25/f5-install-checks.sql` (se ejecuta también en el entorno de revisión, con
`psql -At -F '|' -f …`). Cubre: funciones presentes (C00), función de la revisión 2 ausente (C01), `SECURITY DEFINER` y
`search_path` vacío (C02), propietario sin RLS frente a cada tabla (C03), privilegios de tabla del propietario (C04, C05),
EXECUTE denegado a anon/authenticated/service_role/authenticator y sin concesión a PUBLIC (C06, C07), disparadores activos y
enlazados (C08, C09), guarda de autoridad existente intacta (C10), RLS sin política de escritura en `athlete_programs` (C11),
rechazo de aislamiento presente (C12) e información de privilegios de escritura (C13, solo informativa).

Límites: `supabase_admin` como instalador no se probó (se tiene como superusuario en el laboratorio). La escritura con el rol
`supabase_admin` queda exenta por nombre; no se probó. `authenticated` conserva `USAGE` sobre el esquema `private` (histórico).

## 3. Error 40001 y reintentos (punto 3)

Observado: **[V lab]**
- PostgREST ejecuta cada petición (incluidas las RPC) en `READ COMMITTED`, y las cabeceras de la petición no cambian el nivel
  (sonda local con una función de prueba que se retiró). En ese nivel 40001 no aparece por conflictos de lectura/escritura;
  los bloqueos se resuelven esperando (≈4 s en las pruebas) y el interbloqueo (40P01) no apareció en 48 sesiones mezcladas.
- 40001 solo se observó en sesiones SQL directas REPEATABLE READ/SERIALIZABLE (RPC con la activación primero). **[S]** que la
  versión de PostgREST del entorno remoto se comporte igual.
- El rol `authenticated` tiene `statement_timeout=8s` y `authenticator` `lock_timeout=8s` en el laboratorio: una escritura
  heredada que espere más de 8 s por la activación fallaría por tiempo, no por 40001. **[?]** valores del remoto.

Decisión sobre reintentos: **no hay reintento automático.** Motivos: la RPC de activación no es idempotente (un segundo intento tras un
éxito con respuesta perdida da `GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS`), y el cliente no distingue "rechazado" de "aplicado pero sin
respuesta". 40001 y 40P01 sí garantizan que nada se aplicó, pero como en el navegador no se alcanzan, no se añade un bucle que no
se puede probar de extremo a extremo. Qué se hizo (`src/utils/writeResult.js`, probado en `npm test`):
- 40001/40P01 → mensaje claro «No se aplicó ningún cambio… recarga… no se repite automáticamente» (sin texto crudo del servidor);
- `GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED` → mensaje propio;
- `GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS` en la activación → «puede que la activación anterior sí se haya aplicado: recarga»;
- aplicado a la activación, al guardado de nutrición y al cambio de estado del coach (`ClientProfile.jsx`) y a las escrituras del atleta
  (`ElArquitecto.jsx`). Pruebas unitarias sin base de datos; **no** hay prueba de navegador de estos mensajes (la ruta no se alcanza desde el navegador).
- Si más adelante se quisiera un reintento: solo para 40001/40P01 explícitos, un único intento, con espera corta, y nunca para
  respuestas inciertas (red, 5xx, tiempo agotado).

## 4. Plan de aplicación en un entorno de revisión aislado (punto 4)

### 4.1 Qué NO se asume
- Que la beta de Netlify use una base distinta de producción. `netlify.toml` no fija ninguna URL de Supabase (dice que las
  variables públicas se configuran en Netlify) y el contexto `beta` solo repite el comando de compilación. **[?]**
- Que el proyecto con el que está enlazado este repositorio sea el de revisión: existe `supabase/.temp/project-ref` (enlace del CLI a un
  proyecto remoto). No se ha comprobado a cuál apunta ni se ha usado. Un `supabase db push` desde este directorio iría a ese
  proyecto: **no ejecutarlo**; usar siempre `--db-url` explícita o un directorio sin enlace.

### 4.2 Identificación inequívoca (hacer ANTES de tocar nada, solo lectura)
1. La persona responsable del proyecto anota por escrito: nombre y *project ref* del entorno de revisión y el *project ref* de
   producción (no se copian en este repositorio).
2. Comparar con la evidencia independiente: (a) el host de la cadena de conexión contiene el ref de revisión; (b) la URL de
   Supabase que el bundle de la beta de Netlify tiene embebida (se ve en el JS publicado; es pública) — si su ref coincide con
   el de producción, la beta comparte base con producción y **no sirve** como entorno de revisión; (c) si la beta no coincide
   con ninguno, pedir el dato a quien administra Netlify (no verificable desde este repositorio).
3. Dentro de la base: crear un marcador es una escritura, así que se usa solo lectura: `select current_database(),
   current_user;`, y comparar `select count(*) from public.users_master;` y emails con el criterio de «solo cuentas ficticias»
   (si aparece una cuenta real, parar: es producción o una copia con datos reales).
4. Opciones, de más a menos recomendable: (A) proyecto Supabase nuevo y vacío creado para la revisión, con las migraciones del
   repositorio aplicadas y datos ficticios; (B) rama de base de datos de Supabase (supone coste y que parte de producción: revisar
   que no copie datos reales); (C) repetir solo el laboratorio local. No usar producción en ningún caso.

### 4.3 Precondiciones (solo lectura, parar si algo falla)
1. Historial de migraciones del entorno = migraciones del repositorio hasta `20261031000001` (A2.3), sin faltantes ni extras.
   Comparar `supabase_migrations.schema_migrations` con `ls supabase/migrations`. La propuesta es posterior a todas.
2. Existen `athletes_profile`, `athlete_programs`, el esquema `private` y el disparador `trg_guard_athlete_profile_authority`.
3. Rol instalador: `select rolname, rolsuper, rolbypassrls from pg_roles where rolname = current_user;` debe ser superusuario o
   `BYPASSRLS` (la propia migración lo exige y aborta si no). Anotar quién es.
4. Estado previo de grants de `athlete_programs` (comprobación C13) y de `athletes_profile`; guardarlo para la revisión.
5. Punto de restauración: copia/backup del entorno de revisión antes de aplicar (aunque solo tenga datos ficticios).
6. Cuentas de prueba ficticias: un atleta con programa NUTRITION/BOTH, uno sin programa, uno con programa vencido/cancelado, un coach
   EVOLUCION/ELITE asignado, un coach IGNICION, un coach no asignado, un Super Admin. Sin cuentas reales.

### 4.4 Aplicación
1. Fuera de horario de uso; un solo operador.
2. `psql --single-transaction --set ON_ERROR_STOP=1 --dbname "<URL de revisión explícita>" -f supabase/proposed-migrations/20261113120000_genesis_legacy_nutrition_coexistence_f5.sql`
   con el rol de la precondición 3. La URL se pasa por entorno, nunca por el repositorio. Si la precondición de la migración
   aborta, no queda nada (es una sola transacción) y se revisa el rol.
3. Si se aplica así, la migración no queda en el historial: tras la aprobación se ejecuta la reversión del 4.7 en el entorno de
   revisión y se adopta por el flujo normal (`git mv` a `supabase/migrations/` y aplicar con el flujo de despliegue) para que el
   historial sea coherente.

### 4.5 Verificación posterior (todo debe quedar OK)
1. `f5-install-checks.sql`: ninguna fila `FALLA` (C13 es informativa; anotar su valor).
2. Con las cuentas ficticias, por la API de ese entorno: coach asignado y atleta sin programa → guardado; con programa NUTRITION/BOTH
   (incluido vencido/cancelado) → `GENESIS_NUTRITION_LEGACY_FROZEN` y dato intacto; coach IGNICION y no asignado → como antes de
   la migración; Super Admin → misma regla; escrituras de alertas/herramientas con programa → permitidas; activación por la RPC → correcta;
   INSERT/UPDATE/DELETE directo sobre `athlete_programs` con la sesión de coach → rechazado/0 filas. (Son las pruebas de
   `f5-corrections`, `f5-coexistence` y `f5-install`; los guiones actuales usan `docker exec` del laboratorio, así que contra
   un remoto se repiten manualmente o con una versión adaptada que se revise antes.)
3. Carrera: dos sesiones SQL en READ COMMITTED (escritura heredada primero y activación primero, retención de unos segundos),
   resultado esperado igual que en `lab:a25:conc`. No repetir REPEATABLE READ/SERIALIZABLE más que como humo (una vez, para ver
   `GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED`).
4. Navegador contra una compilación que apunte a ese entorno (no a producción): ElArquitecto y ClientProfile con las cuentas de
   prueba; alertas reales y exportables históricos conservados.
5. Comparar el resumen (`md5` de `athletes_profile` y `athlete_programs`) antes y después: no debe cambiar ningún dato por la instalación.

### 4.6 Criterios de parada
Cualquier fila `FALLA`; una cuenta real en el entorno; historial de migraciones distinto; una escritura heredada guardada con
programa NUTRITION/BOTH; un FROZEN para un caso sin programa; cualquier diferencia de datos tras la instalación.

### 4.7 Reversión (probada en el laboratorio, F5I-08)
```sql
drop trigger trg_guard_athlete_legacy_nutrition on public.athletes_profile;
drop trigger trg_lock_athlete_for_program on public.athlete_programs;
drop function private.guard_athlete_legacy_nutrition();
drop function private.lock_athlete_for_program();
```
No altera datos: la propuesta no crea ni cambia filas, columnas, RLS ni privilegios de tabla. Lo que se escribió mientras la
guarda estaba activa permanece. Mitigación rápida sin borrar objetos (requiere ser propietario de la tabla):
`alter table public.athletes_profile disable trigger trg_guard_athlete_legacy_nutrition;`. Verificar después con una variante de las
comprobaciones esperando ausencia (C00 debe indicar 0 funciones).

## 5. Qué sigue abierto
Decisión de revisión sobre la propuesta; identidad real del entorno de revisión y de la beta; grants de `athlete_programs` en
el remoto; valores de `statement_timeout` y `lock_timeout` del remoto; etiquetado de alertas históricas; importación o cutover de lo
heredado; autor = revisor; `VERSION_EXPIRED` por paso natural del tiempo; `lab:up`/`lab:down` históricos incompletos (d6034b3).

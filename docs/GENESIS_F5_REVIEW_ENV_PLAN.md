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

Pruebas en el laboratorio (`npm run lab:a25:install`, 43/43 en la última corrida): [V lab]
- instalación como `postgres`: precondición pasa y 27 comprobaciones de solo lectura salen (26 OK y 1 informativa);
- instalador sin privilegios de tabla → `GENESIS_F5_PRECONDITION` (privilegios) y no queda ningún objeto;
- instalador con privilegios pero sin RLS → `GENESIS_F5_PRECONDITION` (no ignora RLS) y no queda ningún objeto;
- instalador distinto de `postgres` con `BYPASSRLS` (rol ficticio): instala, es el propietario y todo funciona (FROZEN con programa,
  guardado sin programa, la función de trigger no es invocable por `authenticated`);
- propietario cambiado a mano a un rol sin RLS: la comprobación C03 lo marca como FALLA (y se registra el fallo en abierto);
- reversión completa y retirada de los roles de prueba (las dos opciones de reversión, en 4.8).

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

Versión corregida el 14 noviembre 2026 tras la revisión externa del plan.

### 4.1 Qué NO se asume
- Que un proyecto Supabase vacío pueda reconstruirse aplicando las migraciones del repositorio. **[V]** No se puede: ninguna de
  las 55 migraciones crea `users_master`, `coaches_profile`, `athletes_profile`, `daily_logs` ni `athlete_daily_metrics`, ni el tipo
  `b2b_tier` (búsqueda en `supabase/migrations/`); la primera (`20260823170559_genesis_core_integrity_001.sql`) empieza con
  `alter table public.coaches_profile`. Comprobado también ejecutándola en una base vacía desechable dentro del laboratorio local
  (creada y borrada): `ERROR: relation "public.coaches_profile" does not exist`. Falta el esquema base histórico y **no se inventa**.
- Que la beta de Netlify use una base distinta de producción. `netlify.toml` no fija ninguna URL de Supabase (las variables públicas se
  configuran en Netlify) y el contexto `beta` solo repite el comando de compilación. **[?]**
- Que el proyecto con el que está enlazado este repositorio sea el de revisión: existe `supabase/.temp/project-ref` (enlace del CLI a un
  proyecto remoto, no comprobado ni usado). Un `supabase db push` iría a ese proyecto: **no ejecutarlo**; usar siempre una conexión
  explícita o un directorio sin enlace.
- Que el laboratorio local reproduzca los privilegios del remoto (en él `authenticated` y `anon` tienen escritura sobre
  `athlete_programs`, contra lo que decía la migración 002b6d).

### 4.2 Opciones de entorno remoto aislado: qué está disponible y qué no
| Opción | Estado | Evidencia / bloqueo |
|---|---|---|
| A. Proyecto Supabase nuevo y vacío + migraciones del repositorio | **No viable hoy** | [V] falta el esquema base (4.1). Solo serviría si se aporta primero un esquema base real |
| B. Proyecto nuevo + volcado SOLO DE ESQUEMA del entorno real (`pg_dump --schema-only`, sin datos) y después las migraciones que falten | **Vía recomendada, bloqueada por autorización** | Leer el esquema del proyecto real es una lectura remota que requiere tu autorización explícita y credenciales que no se han usado. Da el esquema y los privilegios fieles (comprobación C13). Los propietarios quedan como el rol que restaura: repetir las comprobaciones de 4.7 |
| C. Rama de base de datos de Supabase | **No evaluada** | [?] no se sabe si la rama aplica el historial del repositorio sobre una base vacía (fallaría igual) o clona la base real (podría traer datos reales). No se ha creado ni consultado ninguna |
| D. Restaurar el esquema base desde el laboratorio histórico local (como hace `lab:a25:up`) en un proyecto remoto nuevo | **Posible técnicamente, fidelidad no demostrada** | [V] el laboratorio local se construyó así. [?] no hay evidencia de que ese esquema coincida con el del entorno real (la propia prueba mostró diferencias de privilegios). `scripts/lab/up.mjs` es un guion mínimo: el origen del esquema histórico no es reproducible desde el repositorio |
| E. Solo laboratorio local `genesis-a25` | **Disponible y verificado** | Es lo ejecutado hasta ahora; no es un entorno remoto ni demuestra el comportamiento del proveedor |

Decisión pendiente (tuya): autorizar B (lectura de esquema del entorno real, sin datos) o aportar otro esquema base verificado. Hasta
entonces no existe un entorno remoto aislado realmente disponible; el plan siguiente queda preparado pero NO se ha ejecutado fuera de E.

### 4.3 Identificación inequívoca del entorno (antes de tocar nada, solo lectura)
Ningún dato de contenido (recuentos de usuarios, correos de prueba) demuestra identidad: solo sirve como comprobación adicional de
«no hay datos reales». La identidad se establece contrastando **tres fuentes independientes** que deben coincidir:
1. **Proyecto/ref**: la persona responsable anota por escrito, fuera del repositorio, el *project ref* y el nombre del entorno de
   revisión y los de producción, y los contrasta con el panel del proveedor (o `supabase projects list`, que solo lee).
2. **Conexión**: la cadena de conexión que se va a usar se guarda en variables de entorno, nunca en archivos del repositorio ni en la
   salida. Un guion compara que su host contiene el ref de revisión y **no** el de producción e imprime solo «coincide / no coincide».
   No se imprime la cadena, la contraseña, claves ni tokens. Además, `select current_database(), current_user, version();`.
3. **URL pública de la aplicación**: el *ref* embebido en la URL de Supabase del bundle publicado de la beta (es público) debe ser
   el del entorno de revisión y distinto del de producción. Si coincide con producción, la beta comparte base con producción y no sirve
   como entorno de revisión. Si no se puede contrastar, se pide el dato a quien administra Netlify.
Si alguna de las tres no coincide, o falta, se detiene todo. Después, y solo como comprobación de seguridad adicional, confirmar que
no hay cuentas reales.

### 4.4 Precondiciones (solo lectura, parar si algo falla)
1. Orden e historial de migraciones: el historial del entorno, **comparado con el repositorio**, no tiene faltantes ni extras.
   En el repositorio hay 55 migraciones con versiones únicas (la última, `20261031000001`); la propuesta
   (`20261113120000`) es posterior a todas. Se desconoce el historial del entorno remoto [?]: si tiene versiones posteriores a
   `20261031000001` aplicadas fuera del repositorio (p. ej. desde el panel o con el MCP, que estampa la hora de aplicación), el
   nombre definitivo debe ser posterior a la mayor versión de **ambos** historiales, o habría que usar `--include-all`. El nombre
   definitivo NO se elige hasta tener esa comparación. La propuesta no se mueve a `supabase/migrations/` y no se ejecuta `db push`.
2. Existen `athletes_profile`, `athlete_programs`, el esquema `private` y el disparador `trg_guard_athlete_profile_authority`.
3. Rol instalador: superusuario o `BYPASSRLS` (la migración lo exige y aborta). Anotar quién es y su configuración.
4. Estado previo de privilegios de `athlete_programs` y `athletes_profile` (comprobación C13); guardarlo.
5. Punto de restauración del entorno de revisión antes de aplicar.
6. Cuentas de prueba ficticias: atleta con programa NUTRITION/BOTH, sin programa, con programa vencido o cancelado; coach EVOLUCION/ELITE
   asignado, coach IGNICION, coach no asignado, Super Admin.

### 4.5 Referencias de integridad: tres momentos distintos, nunca se mezclan
- **Referencia A — antes de instalar**: resumen (`md5` de `jsonb_agg(to_jsonb(t) order by id)`) de `athletes_profile` y `athlete_programs`,
  y catálogo (funciones del esquema `private`, disparadores, privilegios).
- **Referencia B — inmediatamente después de instalar, antes de crear fixtures ni ejecutar pruebas**: los mismos resúmenes. **A y B
  deben ser idénticas** (la propuesta no escribe datos). Probado en local: `F5I-01d`.
- **Referencia C — antes de las pruebas que alteran datos ficticios, y D — después**: C se toma tras crear las cuentas de prueba y
  antes de las pruebas; D al terminar. **C y D NO son iguales** (las pruebas escriben a propósito); no se comparan con A ni B. Lo que
  se verifica en C→D es solo lo esperado de cada prueba (qué filas cambiaron y cuáles no), y que los datos de otros atletas no cambian.
- Cada cambio de estado posterior (desactivar, reactivar, revertir) se compara solo con el instante inmediatamente anterior, sin
  escrituras entre ambos (probado: `F5I-10a`, `F5I-11a`).

### 4.6 Aplicación y verificación posterior
1. Fuera de horario de uso; un solo operador; conexión explícita ya contrastada (4.3).
2. `psql --single-transaction --set ON_ERROR_STOP=1` con la conexión de revisión (por variable de entorno) y el archivo de
   `supabase/proposed-migrations/`. Si la precondición de la migración aborta, no queda nada. Al no pasar por `db push`, la migración
   no queda en el historial; tras la aprobación se revierte por completo (4.8) y se adopta por el flujo normal con el nombre definitivo.
3. Referencia B y comprobaciones de solo lectura inmediatas: `f5-install-checks.sql` (ninguna fila `FALLA`; C13 es informativa).
   Verifican **propietario efectivo** de las dos funciones, **capacidad frente a RLS** (superusuario, `BYPASSRLS` o propietario de la tabla
   sin `FORCE`), **privilegios de tabla** del propietario, **EXECUTE** (nadie salvo el propietario; ni PUBLIC), `SECURITY DEFINER` y
   `search_path` vacío, disparadores activos y enlazados, RLS de `athlete_programs` sin política de escritura.
4. **Comportamiento de la guarda** (con las cuentas ficticias, por la API de ese entorno): coach asignado o atleta sin programa → guarda;
   con programa NUTRITION/BOTH (incluido vencido o cancelado) → `GENESIS_NUTRITION_LEGACY_FROZEN` y dato intacto; coach IGNICION,
   coach no asignado → como antes; Super Admin → misma regla; alertas/herramientas con programa → permitidas; activación por la RPC →
   correcta; INSERT/UPDATE/DELETE directo en `athlete_programs` con sesión de coach → rechazado o 0 filas. En una sesión SQL se pueden
   comprobar dentro de `begin; set local role authenticated; select set_config('request.jwt.claims', '<claims del usuario ficticio>', true); …; rollback;`
   sin dejar cambios.
5. Carrera: dos sesiones en READ COMMITTED (escritura primero y activación primero, con retención de unos segundos), resultado esperado como
   en `lab:a25:conc`. REPEATABLE READ y SERIALIZABLE solo como humo, una vez.
6. Referencias C/D alrededor de las pruebas que escriben (4.5).
7. Navegador contra una compilación apuntada a ese entorno: ElArquitecto y ClientProfile con cuentas de prueba.

### 4.7 Cuándo repetir las comprobaciones de propietario, RLS y privilegios
Un cambio futuro de propietario o de permisos obliga a repetir `f5-install-checks.sql` y el comportamiento de la guarda (4.6.4):
`alter function … owner to`, `alter role … bypassrls/nosuperuser`, `grant`/`revoke` sobre las tablas, el esquema `private` o las funciones,
`alter table … force row level security`, cualquier migración que sustituya o reemplace las funciones o los disparadores, y
**cualquier restauración, copia o rama de la base** (un volcado con `--no-owner` deja como propietario al rol que restaura: así quedó
el laboratorio local). Observado en local: con un propietario sin RLS la guarda falló en abierto (F5I-07); no hay aviso automático,
solo estas comprobaciones lo detectan.

### 4.8 Reversión: dos opciones distintas con consecuencias y comprobaciones distintas
Ambas probadas en el laboratorio (`F5I-10`, `F5I-11`) con `tools/local-lab/a25/f5-reversal-checks.sql`:

| | Desactivar solo la guarda | Reversión completa |
|---|---|---|
| Orden | `alter table public.athletes_profile disable trigger trg_guard_athlete_legacy_nutrition;` (requiere ser propietario de la tabla) | `drop trigger trg_guard_athlete_legacy_nutrition on public.athletes_profile; drop trigger trg_lock_athlete_for_program on public.athlete_programs; drop function private.guard_athlete_legacy_nutrition(); drop function private.lock_athlete_for_program();` |
| Qué conserva | Las dos funciones y el disparador de bloqueo de `athlete_programs` (sigue tomando `FOR SHARE`); el disparador de la guarda existe, desactivado | Nada de la propuesta |
| Consecuencia | La guarda no actúa: coaches y atletas vuelven a poder guardar `custom_macros`/`food_preferences` aunque haya programa de nutrición (observado) | Igual para las escrituras heredadas; además la activación deja de tomar el bloqueo. Para proteger de nuevo hay que reinstalar |
| Vuelta atrás | `alter table … enable trigger …` y repetir `f5-install-checks.sql` (probado: el rechazo vuelve) | Reinstalar la propuesta y repetir `f5-install-checks.sql` (probado) |
| Comprobación | `psql -v mode=disabled -f f5-reversal-checks.sql` (R10–R12 deben ser OK) | `psql -v mode=full -f f5-reversal-checks.sql` (R20–R21 deben ser OK) |

En ambas, los datos ya escritos permanecen, la propuesta no cambia filas, RLS ni privilegios de tabla, y la guarda de autoridad anterior y la
RPC de activación quedan intactas (R01–R03). Las comprobaciones de una opción **no valen** para la otra (probado: R10 falla tras la reversión
completa y C08 falla con el disparador desactivado).

### 4.9 Criterios de parada
Cualquier fila `FALLA`; identidad no contrastada por las tres fuentes; una cuenta real; historial de migraciones distinto; A distinta de B;
una escritura heredada guardada con programa NUTRITION/BOTH; un FROZEN para un caso sin programa; cambios de datos fuera de los esperados en C→D.

### 4.10 Próximo paso
Decidir la opción de entorno (4.2). Sin autorización para leer el esquema del entorno real (opción B) o un esquema base verificado, no hay
entorno remoto aislado posible; el siguiente paso ejecutable sin remoto es seguir en el laboratorio local.

### 4.11 Actualización con evidencia remota de solo lectura (14 noviembre 2026)
Detalle y límites en `docs/GENESIS_F5_REMOTE_AUDIT.md`. Sustituye lo que se contradiga en 4.1–4.10:
- **Historial de migraciones [V]:** el proyecto remoto tiene 55 migraciones y coinciden una por una (versión y nombre) con las 55 locales, en el mismo orden; la última es `20261031000001`. El nombre `20261113120000` queda posterior a todas. Siguen sin compararse los **contenidos**.
- **Proyecto [V]:** la cuenta tiene 1 organización y 1 proyecto (`Genesis Suite`, `kfcp…putm`); sin ramas. No existe un proyecto de revisión.
- **Beta [V]:** el bundle público de la beta embebe un único ref de Supabase, el de `Genesis Suite`. La beta **comparte** el único proyecto existente; no sirve como entorno aislado. Falta confirmar qué usa `main` y la variable por contexto en Netlify [?].
- **Privilegios [V]:** en el remoto `authenticated` y `anon` NO tienen INSERT/UPDATE sobre `athlete_programs` (el laboratorio local sí los tenía); la comprobación C13 en el remoto debería mostrar `false` en los cuatro. Si no, parar.
- **Propietario [V]:** `postgres` (no superusuario, con `BYPASSRLS`) y propietario de todas las funciones y tablas de `public`/`private`: la precondición de la revisión 5 se cumpliría con ese rol.
- **Tiempos [V]:** `authenticated` `statement_timeout=8s`; `authenticator` `statement_timeout=8s` y `lock_timeout=8s`. READ COMMITTED confirmado en una sesión de lectura.
- **Opciones de 4.2:** A sigue no viable; B (volcado solo de esquema) está **autorizada pero bloqueada**: exige crear un proyecto nuevo y una credencial de lectura, ninguna disponible ahora; C no es necesaria (no hay ramas, y no se evaluó su coste); E sigue siendo lo único ejecutable.

## 5. Qué sigue abierto
Decisión de revisión sobre la propuesta; identidad real del entorno de revisión y de la beta; grants de `athlete_programs` en
el remoto; valores de `statement_timeout` y `lock_timeout` del remoto; etiquetado de alertas históricas; importación o cutover de lo
heredado; autor = revisor; `VERSION_EXPIRED` por paso natural del tiempo; `lab:up`/`lab:down` históricos incompletos (d6034b3).

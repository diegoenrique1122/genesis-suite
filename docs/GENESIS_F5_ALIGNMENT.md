# F5 — alineación del laboratorio `genesis-a25` con el remoto (14 noviembre 2026)

Alcance: se ajustó **solo** `genesis-a25` (privilegios; sin datos ni definiciones). No se tocó `genesis-local-lab` ni el remoto (solo
consultas `select` al catálogo, sin datos). La propuesta sigue en `supabase/proposed-migrations/`, sin aplicar. **No se afirma equivalencia
total del esquema**: solo se compara lo que lista este documento.
Leyenda: **[V]** verificado ahora; **[?]** no comprobado.

## 1. Método
`tools/local-lab/a25/f5-catalog-fingerprint.sql` (solo lectura) produce una huella del catálogo: propietario/RLS de las dos tablas,
privilegios por rol (tabla y columna), columnas, restricciones, políticas, triggers, roles (atributos y tiempos), `USAGE` de esquemas y, para las
88 funciones de `public`/`private`, propietario, `SECURITY DEFINER`, configuración, hash de ACL y hash del cuerpo. Se ejecutó igual en el
laboratorio y en el remoto (proyecto único `Genesis Suite`, ref `kfcp…putm`, identificado por `list_projects` antes de consultar).

## 2. Qué difería y qué se alineó (antes → después)
| Elemento | Remoto [V] | Laboratorio antes | Laboratorio ahora |
|---|---|---|---|
| `athlete_programs`: `anon` | sin privilegios | todos | sin privilegios ✔ |
| `athlete_programs`: `authenticated` | solo `SELECT` | todos | solo `SELECT` ✔ |
| `athletes_profile`: `anon` | sin privilegios | todos | sin privilegios ✔ |
| `athletes_profile`: `authenticated` | `SELECT` + `UPDATE` | todos | `SELECT` + `UPDATE` ✔ |
| `EXECUTE` de las 29 funciones de `public` (incl. `genesis_coach_activate_athlete_program`) | solo `authenticated`/`service_role` según función (3 plantillas) | 24 de 29 con `EXECUTE` también para `anon` (y `authenticated`/`service_role`) | igual que el remoto (hash de ACL idéntico en las 88 funciones) ✔ |
| Políticas de las dos tablas | 1 + 2, mismos hashes | iguales | iguales |
| Triggers (20) y políticas (54) de todo `public`/`private` | hash `e842fa88` / `a44f8a1c` | igual | igual |
| Roles `anon`/`authenticated`/`authenticator`/`service_role`/`postgres` | atributos y tiempos (3 s / 8 s / 8 s + 8 s) | iguales | iguales |
| Propietario de tablas y funciones | `postgres`, sin `FORCE RLS` | igual | igual |

Aplicado con `tools/local-lab/a25/align-remote-privileges.sql`, que `lab:a25:up` ejecuta tras instalar A2.1–A2.3 y **solo desde ese flujo**:
1. **Destino:** el flujo ya verificó contenedor, proyecto y puerto de `genesis-a25`; además el script exige `set genesis.align_target = 'genesis-a25'` y
   se niega (`ALINEACION_RECHAZADA`) si falta o es otro. Sin ese valor no ejecuta ningún `GRANT`/`REVOKE`.
2. **Firmas completas** (nombre + lista de argumentos, `pg_get_function_identity_arguments`, 29 firmas, idénticas a las del remoto: misma cuenta y mismo hash):
   cada función esperada debe existir **una vez**; se rechazan las ausentes, las duplicadas y **cualquier función inesperada** en `public`
   (incluida una sobrecarga nueva). Ya no se identifica por cuatro caracteres de un hash.
3. **Una transacción**: validación → `GRANT`/`REVOKE` → comprobación posterior de privilegios **efectivos** (`has_table_privilege`,
   `has_column_privilege`, `has_function_privilege`: incluyen `PUBLIC` y la herencia de roles) para `anon`, `authenticated`, `authenticator`,
   `service_role` (y `postgres` en funciones), más ausencia de `PUBLIC` en las tablas y ACL exacta de cada función. Si cualquier comprobación falla
   (`ALINEACION_NO_COMPLETADA`) se revierte todo: no queda una alineación parcial y `lab:a25:up` no imprime «alineado» ni «listo».
Prueba propia: `npm run lab:a25:align` (`f5-align.test.mjs`).

## 3. Diferencias que SIGUEN (no corregidas; relevancia para la migración)
1. **Cuerpo de 18 funciones** distinto (hash de `prosrc`): `private.`{`athlete_id_from_evidence_object_name`, `broadcast_genesis_chat_change`,
   `can_insert_athlete_evidence_object`, `can_manage_genesis_brand_asset`, `can_read_athlete_evidence_object`, `can_read_athlete_user_data`,
   `can_read_badge_catalog`, `can_receive_genesis_chat_broadcast`, `current_athlete_profile_id`, `genesis_chat_topic`, `guard_athlete_owned_row_write`,
   `guard_daily_log_write`, `normalize_athlete_evidence_input`} y `public.`{`complete_athlete_onboarding`, `evaluate_athlete_badges`,
   `get_coach_roster_activity`, `resolve_coach_invite`, `save_daily_discipline_checkin`}. El esquema base del laboratorio viene de un volcado del
   laboratorio histórico, anterior a esas migraciones. **Relevancia: ninguna conocida** para la propuesta: las políticas de `athlete_programs` y
   `athletes_profile` solo llaman a `is_super_admin`, `is_assigned_coach` y `can_read_athlete_profile`, y todas las funciones que mencionan
   `athlete_programs` (RPC de activación, funciones de nutrición) tienen **cuerpo idéntico**. Que sean irrelevantes es una inferencia sobre la ruta
   usada, no una demostración.
2. **Privilegios de otras 23 tablas** más permisivos en el laboratorio (p. ej. `anon` con todo sobre `users_master`, `daily_logs`…). Recuentos de
   políticas y RLS iguales. La propuesta no toca esas tablas; **no se corrigieron** para no ampliar el alcance. Las pruebas que dependan de ellas
   deben anotarlo.
3. Restricción `athlete_programs_duration_pair_chk`: hash distinto solo por el formato de paréntesis de `pg_get_constraintdef` (mismo predicado);
   efecto nulo, causado por volcado/restauración.
4. **[?] No cubierto por la huella:** esquema `auth`, `storage`, `realtime`, publicaciones, Edge Functions, configuración de Auth, secuencias,
   tipos, comentarios, ACL por defecto, índices no ligados a restricciones, y los datos. No se afirma equivalencia total del esquema.

## 4. Pruebas repetidas (laboratorio alineado) y qué es histórico
Corridas **nuevas, con el laboratorio alineado** (14 nov 2026), ejecutadas en serie:
| Suite | Resultado | Run |
|---|---|---|
| instalación (`lab:a25:install`) | 43/43 | 89a43b |
| correcciones (`lab:a25:corr`) | 36/36 | 8abad5 |
| coexistencia (`lab:a25:coex`) | 29/29 | b348e9 |
| revisión de la propuesta (`lab:a25:coexrev`) | 32/32 | d44633 |
| concurrencia (`lab:a25:conc`) | 45/45 | 1e5800 |
| base A2.5 / F5.3 / F5.4 (`test`, `f53`, `f54`) | 20/20 · 14/14 · 12/12 | — (corrida del 14 nov; el 18 nov f53 14/14 y f54 43 comprobaciones, ver resumen de integración §11) |
| navegador (escritorio + móvil) | **104/104** (2.ª corrida) | b709132 |

Notas honestas:
- La primera tanda se lanzó dos veces a la vez por error (dos procesos sobre el mismo laboratorio): dio fallos espurios (rol de prueba inexistente,
  interbloqueo, sumas distintas) y se **descartó** entera; los números de arriba son de una tanda posterior en serie.
- Tras alinear, **tres comprobaciones cambiaron de expectativa** (no de comportamiento de la propuesta): F5I-09b/c/d (el rechazo de escritura directa en
  `athlete_programs` ahora lo da el privilegio —`permission denied`— y ya no la RLS, como en el remoto) y F5X-06d/07b (un anónimo recibe
  `permission denied` en vez de 0 filas; en ambos casos **no cuenta como guardado**). Se actualizaron las pruebas y los títulos.
- Navegador: la **primera** corrida alineada dio 93 PASS y 1 FAIL (`D-FATAL`: tiempo de espera de 60 s en el inicio de sesión de un atleta nuevo tras
  la paso 08p); **no se reprodujo** en la segunda corrida (104/104). Causa no investigada: se trata como intermitente, no como resuelta.
- **Históricos (no repetidos):** `lab:a25:selftest`, `lab:a25:historic`; los números de revisiones anteriores (p. ej. 43/43 de run 86da42, 36/36 de
  d234ba) eran con el laboratorio permisivo y ya no son la referencia.
- Siguen sin hacerse: cuentas reales, otros navegadores, dispositivo real, `VERSION_EXPIRED` por tiempo natural.

## 5. Últimos ajustes (mismo día) y su prueba
- Firmas completas, control de destino, transacción única y comprobación de privilegios efectivos (sección 2). Pruebas nuevas `lab:a25:align`
  **26/26** (run 1a7d32): destino no declarado o distinto → rechazado y sin cambios; ejecución normal que corrige privilegios más amplios
  (incluido `PUBLIC`) y es idempotente; firma ausente, firma con tipo de argumento distinto, función inesperada y firma duplicada → rechazadas
  sin cambios; `EXECUTE` y `INSERT` heredados por un rol ficticio → `ALINEACION_NO_COMPLETADA` y reversión total; un privilegio por columna se
  corrige (REVOKE de tabla lo retira) y se verifica. El laboratorio queda alineado al terminar.
- Prueba nueva F5I-12: el Super Admin desde el navegador **no está exento** (rechazo `GENESIS_NUTRITION_LEGACY_FROZEN`, dato intacto). Install **45/45**
  (run 30bf16).
- Repetidas tras el cambio: corr 36/36 (9a3535), coex 29/29 (b49f14), coexrev 32/32 (8ddb26), conc 45/45 (d6e4cb), selftest 11/11.
- **Pendiente, sin investigar:** el tiempo de espera intermitente de 60 s en el inicio de sesión de un atleta nuevo (navegador, una de dos corridas). El
  navegador no se repitió en este ajuste (no hubo cambios de interfaz); su último resultado completo es 104/104 (b709132).

## 6. Alcance de la guarda `genesis.align_target` (15 noviembre 2026)
- **Dónde se ejecuta [V]:** el script de alineación solo lo invocan `scripts/lab/a25-up.mjs` (`git grep` del repositorio) y `tools/local-lab/a25/f5-align.test.mjs`.
  Ambos lo envían con `docker exec` **dentro del contenedor** de la base de `genesis-a25`; `a25-up.mjs` verifica antes que el contenedor pertenece al proyecto `genesis-a25` y que el
  puerto de la base es el del laboratorio, y el arnés de pruebas hace lo mismo (`assertTarget`). Ningún flujo del repositorio lo ejecuta contra una URL o contra el remoto.
- **Qué es `genesis.align_target`:** una **guarda contra errores accidentales** (por ejemplo, pegar el archivo en un editor SQL, ejecutarlo con `psql -f` en otra base o en el remoto): sin esa
  variable de sesión con el valor exacto `genesis-a25`, el script se niega antes de cualquier `GRANT`/`REVOKE`. **No es un control de seguridad:** cualquiera con acceso SQL puede fijar esa variable
  a mano. La protección real es que el único camino previsto pasa por la comprobación del contenedor; la guarda depende de esa comprobación y no la sustituye.
- **Regla operativa:** no ejecutar el archivo a mano contra el remoto ni contra `genesis-local-lab`. En el remoto este script cambiaría privilegios reales de producción de forma distinta a la migración
  prevista; la auditoría remota solo hizo consultas `select` y no se ejecutó ni se ejecutará ningún `GRANT`/`REVOKE` allí desde este flujo.

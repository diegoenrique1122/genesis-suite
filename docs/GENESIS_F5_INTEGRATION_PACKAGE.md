# F5 — paquete para revisión e integración de la propuesta (14 noviembre 2026)

Estado: **la propuesta NO se movió a `supabase/migrations/` y NO se aplicó en ningún entorno remoto.** Este documento solo ordena lo que
debe cumplirse antes, durante y después de aplicarla, y cómo deshacerla. Detalle y razones en `docs/GENESIS_F5_REVIEW_ENV_PLAN.md`
(§4.3–§4.9), evidencia remota en `docs/GENESIS_F5_REMOTE_AUDIT.md` y alineación del laboratorio en `docs/GENESIS_F5_ALIGNMENT.md`.
Leyenda: **[V]** verificado; **[S]** supuesto; **[?]** falta dato.

## 1. Versión y nombre definitivos (comprobados contra el historial)
- **[V]** Remoto (lectura, 14 nov 2026): 55 migraciones, la última `20261031000001`. Local: 55 archivos en `supabase/migrations/`, la última
  `20261031000001`; coinciden por versión y nombre, en orden.
- **[V]** La propuesta lleva la versión `20261113120000` y el nombre `genesis_legacy_nutrition_coexistence_f5`: es **posterior a las 55**, así
  que no obliga a usar `--include-all` ni reordena nada, y el nombre no colisiona con ninguna migración existente.
- **Regla para el día de adoptarla:** volver a listar el historial remoto. Si apareció cualquier versión **mayor o igual** a `20261113120000`,
  o un nombre igual, renombrar la propuesta con una versión posterior a la última remota antes de moverla. No se mueve hoy.
- **[?]** Siguen sin compararse los **contenidos** de las 55 migraciones remotas con los archivos locales (solo versión y nombre).

## 2. Precondiciones (todas deben cumplirse; si una falla, parar)
1. **Identidad por tres fuentes** (plan §4.3): el ref del proyecto de destino, la conexión usada y la URL pública coinciden y son el entorno de
   revisión previsto. Hoy el único proyecto de la cuenta es el que usa la beta [V]: **no aplicar la propuesta ahí como si fuera un entorno
   aislado.** Aplicarla en el proyecto real es una decisión distinta que requiere aprobación explícita y su propio plan.
2. **Rol instalador:** `postgres` (no superusuario, `BYPASSRLS`, propietario de `athlete_programs` y `athletes_profile`, sin FORCE RLS) [V en el
   remoto]. La propuesta lo exige con un bloque `DO` inicial que aborta si no se cumple (superusuario, `BYPASSRLS` o propietario sin FORCE RLS,
   más `SELECT` en `athlete_programs` y `SELECT` + `UPDATE`/`DELETE` en `athletes_profile`). Un propietario que no ignore RLS dejaría la guarda
   «abierta»: se observó en el laboratorio (F5I-07).
3. **Huella previa de solo lectura:** ejecutar `tools/local-lab/a25/f5-catalog-fingerprint.sql` y guardarla (referencia A). Debe mostrar, para
   `athlete_programs`: `anon` sin privilegios y `authenticated` solo `SELECT`; para `athletes_profile`: `authenticated` `SELECT`+`UPDATE`, `anon`
   nada; política única de lectura en `athlete_programs`; dos triggers de autoridad en `athletes_profile` y **ninguno** de la propuesta.
4. **Referencias de integridad A/B** (plan §4.5): recuentos y sumas de comprobación antes y justo después de instalar, sin mezclar con las de
   pruebas que alteran datos. Solo recuentos y hashes, no datos personales.
5. **Sin ventana de escritura:** la propuesta toma bloqueos breves sobre `athletes_profile` y `athlete_programs` (`CREATE TRIGGER`); aplicarla en
   un momento sin tráfico de coaches y con el `lock_timeout`/`statement_timeout` de la sesión instaladora acotados (los roles de la API tienen 8 s).

## 3. Orden de aplicación
1. Confirmar §1 y §2. 2. Una sola migración, una sola transacción (`psql -1` o el flujo de migraciones, que aplica el archivo completo y
registra la versión). 3. Referencia de integridad B inmediatamente después. 4. `f5-install-checks.sql` (26 `OK` + 1 `INFO` en el laboratorio; en el
remoto C13 debe informar `false` en los cuatro privilegios de escritura de `authenticated`/`anon` sobre `athlete_programs`). 5. Comportamiento con
cuentas **ficticias**: escritura heredada bloqueada con programa NUTRITION/BOTH (`GENESIS_NUTRITION_LEGACY_FROZEN`) y permitida sin él; activación
del programa por la RPC. **El Super Admin desde el navegador NO está exento**: entra como rol `authenticated` y la guarda lo rechaza igual que a un coach o un atleta (probado en el laboratorio, F5I-12). Solo quedan exentas las sesiones SQL de `postgres`, `service_role` y `supabase_admin` (la RPC definidora y la función de borde con `service_role`). 6. Repetir la huella: como **excluye por nombre** los dos triggers y las dos funciones de la propuesta, debe ser **idéntica** a la referencia A
(privilegios, políticas, restricciones, propietarios, ACL de funciones). Cualquier diferencia significa que la instalación cambió algo más: parar.
Los dos triggers (`trg_guard_athlete_legacy_nutrition` en `athletes_profile`, `trg_lock_athlete_for_program` en `athlete_programs`) y las dos
funciones de `private` se comprueban aparte con `f5-install-checks.sql`.

## 4. Verificación posterior y cuándo repetirla
- `f5-install-checks.sql` (propietario, `SECURITY DEFINER`, `search_path` vacío, sin EXECUTE para `PUBLIC`/`anon`/`authenticated`, triggers
  habilitados y enlazados, guarda de autoridad intacta, RLS sin política de escritura, rechazo fuera de READ COMMITTED).
- **Repetir** si cambia: el propietario de las funciones, `FORCE RLS` o la RLS de las dos tablas, los `GRANT` sobre ellas, el rol que aplica
  migraciones, o cualquier migración que toque `athletes_profile`/`athlete_programs`.
- **Errores `40001`/`40P01` (lo que se observó, sin afirmar imposibilidad):** en el laboratorio, con una sonda temporal, PostgREST ejecutó cada petición en
  READ COMMITTED y no se pudo cambiar el nivel con cabeceras; en ese nivel no apareció `40001` en las pruebas de concurrencia. `40001` solo se observó en
  sesiones SQL directas REPEATABLE READ/SERIALIZABLE. **No se probó** contra el remoto ni con otras configuraciones, así que no se descarta que algún día
  llegue al navegador. Si llega: mensaje claro («No se aplicó ningún cambio… recarga») y **sin reintento automático** (la RPC de activación no es
  idempotente: repetir devuelve `GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS`). Además, fuera de READ COMMITTED la escritura heredada se rechaza explícitamente
  (`GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED`).

## 5. Reversión (dos opciones, comprobaciones distintas)
- **Desactivar** (`ALTER TABLE … DISABLE TRIGGER trg_guard_athlete_legacy_nutrition`): conserva funciones y el trigger de bloqueo; la guarda deja
  de actuar. Comprobar con `f5-reversal-checks.sql -v mode=disabled`.
- **Completa** (retirar los dos triggers y las dos funciones): vuelve al estado previo. Comprobar con `-v mode=full` y con la huella frente a A.
- Ninguna opción borra ni cambia datos; lo guardado por la vía heredada mientras la guarda estuvo activa no se reconstruye (no hubo escritura).
- El historial de migraciones: si se aplicó con el flujo de migraciones, la reversión manual deja la versión registrada; hay que reparar el
  historial (`migration repair`) solo con aprobación explícita. No se ejecuta nada de esto hoy.

## 6. Qué falta antes de poder aplicarla
Aprobación explícita de la revisión 5; un entorno de revisión aislado real (hoy no existe, ver auditoría remota §5–§6) o la decisión expresa de
usar el proyecto real; confirmar qué usa Netlify `main`; y las pruebas con cuentas reales / otros navegadores / dispositivo real que siguen abiertas.
**F5 no está cerrada.**

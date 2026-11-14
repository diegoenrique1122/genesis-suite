-- PROPUESTA (no aplicada en ningún entorno remoto). F5: coexistencia de nutrición heredada y versionada.
-- Revisión 5 (14 noviembre 2026): precondición del rol instalador (ver antes de la primera función); sin cambios de lógica.
-- Revisión 4 (14 noviembre 2026): rechazo explícito de la escritura heredada fuera de READ COMMITTED (ver abajo).
-- Revisión 3 (13 noviembre 2026): se retira la función privilegiada consultable por authenticated.
-- Revisión 2: decisiones de producto incorporadas y carrera de concurrencia cerrada.
--
-- Problema: con un programa de nutrición, el atleta ve solo el plan versionado, pero el servidor deja que el coach
-- (EVOLUCION o ELITE asignado) o el propio atleta sigan escribiendo athletes_profile.custom_macros y
-- food_preferences. Esas escrituras se confirman y el atleta nunca las ve.
--
-- Regla: mientras el atleta tenga algún programa con service_focus NUTRITION o BOTH (en cualquier estado, también
-- vencido o cancelado, igual que la puerta de ElArquitecto), el navegador no puede cambiar custom_macros ni
-- food_preferences. Sin programa de nutrición no cambia nada.
-- NO se congela coach_customizations: las alertas generales, las herramientas y la gráfica siguen siendo del coach y
-- siguen mostrándose al atleta con programa. El Super Admin desde el navegador queda sujeto a la misma regla.
--
-- Revisión 3 (privilegios): la revisión 2 dejaba private.athlete_has_nutrition_program(uuid) con EXECUTE para
-- authenticated (el trigger era invocador y la necesitaba) y la migración histórica 002b1 concede USAGE sobre el esquema
-- private a authenticated. Cualquier sesión SQL con ese rol podía preguntar si OTRO atleta tiene programa de nutrición
-- (SECURITY DEFINER salta RLS). Ahora no existe ninguna función consultable por authenticated:
--   * private.guard_athlete_legacy_nutrition() es SECURITY DEFINER (propietario: el rol que aplica la migración, postgres,
--     que ignora RLS), con search_path vacío, y consulta athlete_programs en línea. Es función de trigger: ni siquiera
--     puede llamarse directamente, y además no se concede EXECUTE a public, anon ni authenticated.
--   * private.lock_athlete_for_program() sigue siendo SECURITY DEFINER sin EXECUTE para nadie salvo el propietario.
--   * private.athlete_has_nutrition_program(uuid) ya no existe (se elimina si venía de la revisión 2).
-- Contextos de confianza: al ser definidora, current_user dentro de la función es el propietario, así que el rol del
-- llamante se deduce del rol de sesión: el valor de SET ROLE si existe (PostgREST usa authenticated/service_role) y, si
-- no, session_user. Quedan exentos postgres, service_role y supabase_admin, como en guard_athlete_profile_authority.
-- Cambio de matiz: una función SECURITY DEFINER futura que escriba estas columnas se evalúa por el rol del llamante, no
-- por su propietario (hoy no existe ninguna).
--
-- Revisión 4 (aislamiento). La revisión 3 mostró, en REPEATABLE READ, una escritura heredada confirmada DESPUÉS de un
-- programa creado por alta directa o por cambio TRAINING→BOTH (la RPC ya fallaba con 40001). Causa: bajo ese nivel la
-- consulta del programa usa la instantánea de la transacción y no ve lo confirmado después. Regla añadida: cuando un rol NO
-- confiable cambia custom_macros o food_preferences y no se ve ningún programa de nutrición, si la transacción no está en
-- READ COMMITTED se rechaza con GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED (P0001) y no se guarda nada.
--   Protege: solo cambios reales de esas dos columnas por roles no confiables (authenticated, anon, cualquier rol que no sea
--     postgres, service_role ni supabase_admin) en REPEATABLE READ y SERIALIZABLE.
--   No toca: READ COMMITTED (sin cambios), escrituras que no cambian esas columnas (otras columnas, valores iguales),
--     contextos de confianza, ni atletas con programa visible (siguen recibiendo GENESIS_NUTRITION_LEGACY_FROZEN).
--   Consecuencias: el navegador (PostgREST, siempre READ COMMITTED) no se ve afectado; una conexión SQL directa de un rol no
--     confiable en REPEATABLE READ/SERIALIZABLE ya no puede escribir esas columnas aunque el atleta no tenga programa; una
--     RPC SECURITY DEFINER futura se evalúa por el rol del llamante (ver arriba) y bajo esos niveles recibiría este error.
--     Hoy no existe ninguna RPC ni función definidora que escriba estas columnas.
--
-- Carrera (activar un programa mientras otra sesión escribe lo heredado): un trigger BEFORE INSERT/UPDATE en
-- athlete_programs toma FOR SHARE sobre la fila del atleta. La escritura heredada ya tiene bloqueada esa fila cuando
-- corre su trigger (PostgreSQL bloquea la fila antes de ejecutar los triggers BEFORE ROW), así que:
--   * si la escritura heredada va primero, la activación del programa espera a que ella confirme;
--   * si la activación va primero, la escritura heredada espera, y al reanudarse su trigger ve el programa
--     (la consulta se hace dentro de una función volátil: instantánea nueva en READ COMMITTED) y la rechaza.
-- La RPC genesis_coach_activate_athlete_program ya toma FOR UPDATE sobre la fila del atleta antes de insertar, de modo que
-- esa ruta ya se serializaba; el trigger cubre inserciones y cambios de enfoque directos. Niveles de aislamiento distintos
-- de READ COMMITTED: ver docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md (se probaron por separado; no se asume garantía).
--
-- Tablas: public.athletes_profile (solo un trigger; sin cambios de columnas, datos, RLS ni privilegios de tabla) y
-- public.athlete_programs (solo un trigger de bloqueo; sin cambios de columnas ni datos). Funciones nuevas en el
-- esquema private. No borra, migra ni importa datos.
--
-- Pendiente de decisión antes de aplicar: ver docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md (secciones F5).
-- Para aplicar tras la aprobación: git mv a supabase/migrations con el mismo nombre y seguir el flujo de despliegue.
--
-- Reversión:
--   drop trigger trg_guard_athlete_legacy_nutrition on public.athletes_profile;
--   drop trigger trg_lock_athlete_for_program on public.athlete_programs;
--   drop function private.guard_athlete_legacy_nutrition();
--   drop function private.lock_athlete_for_program();

-- Revisión 5 (precondición del rol instalador). Las dos funciones nuevas son SECURITY DEFINER y su propietario será el rol
-- que aplique esta migración (no se asume que sea postgres). La guarda consulta athlete_programs, que tiene RLS: si el
-- propietario NO ignora RLS (ni superusuario, ni BYPASSRLS, ni propietario de la tabla sin FORCE ROW LEVEL SECURITY), la
-- consulta no vería programas ajenos y la guarda FALLARÍA EN ABIERTO (dejaría escribir lo heredado con programa activo).
-- Por eso la migración se aborta, sin cambiar nada, si el rol instalador no cumple. Las comprobaciones posteriores están en
-- tools/local-lab/a25/f5-install-checks.sql (solo lectura, ejecutables también en un entorno de revisión).
do $precondition$
declare
  v_role pg_catalog.pg_roles%rowtype;
  v_table text;
  v_bad text[] := '{}';
begin
  select * into v_role from pg_catalog.pg_roles where rolname = current_user;
  if to_regnamespace('private') is null then
    raise exception 'GENESIS_F5_PRECONDITION: no existe el esquema private';
  end if;
  foreach v_table in array array['public.athletes_profile', 'public.athlete_programs'] loop
    if to_regclass(v_table) is null then
      raise exception 'GENESIS_F5_PRECONDITION: no existe la tabla %', v_table;
    end if;
    if not (v_role.rolsuper or v_role.rolbypassrls
            or exists (select 1 from pg_catalog.pg_class c
                       where c.oid = to_regclass(v_table) and c.relowner = v_role.oid and not c.relforcerowsecurity)) then
      v_bad := v_bad || v_table;
    end if;
  end loop;
  -- Privilegios que las funciones usarán como propietario: leer athlete_programs (guarda) y bloquear filas de athletes_profile
  -- (FOR SHARE exige SELECT más UPDATE o DELETE). Sin ellos fallarían con «permission denied» en cada escritura.
  if not (has_table_privilege(current_user, 'public.athlete_programs', 'SELECT')
          and has_table_privilege(current_user, 'public.athletes_profile', 'SELECT')
          and (has_table_privilege(current_user, 'public.athletes_profile', 'UPDATE')
               or has_table_privilege(current_user, 'public.athletes_profile', 'DELETE'))) then
    raise exception 'GENESIS_F5_PRECONDITION: el rol instalador % no tiene los privilegios de tabla que usarán las funciones (SELECT en athlete_programs; SELECT y UPDATE o DELETE en athletes_profile).', current_user;
  end if;
  if cardinality(v_bad) > 0 then
    raise exception 'GENESIS_F5_PRECONDITION: el rol instalador % no ignora RLS sobre %; la guarda fallaría en abierto. Aplica la migración con el rol propietario del esquema (postgres en Supabase).', current_user, v_bad;
  end if;
end
$precondition$;

create function private.guard_athlete_legacy_nutrition()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_caller text := coalesce(nullif(nullif(pg_catalog.current_setting('role', true), ''), 'none'), session_user::text);
begin
  if v_caller in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  -- Solo importa si cambia contenido heredado de nutrición.
  if new.custom_macros is not distinct from old.custom_macros
     and new.food_preferences is not distinct from old.food_preferences then
    return new;
  end if;

  if exists (
    select 1 from public.athlete_programs p
    where p.athlete_id = old.id and p.service_focus in ('NUTRITION', 'BOTH')
  ) then
    raise exception using errcode = 'P0001', message = 'GENESIS_NUTRITION_LEGACY_FROZEN';
  end if;

  -- Revisión 4: no se ve ningún programa de nutrición, pero fuera de READ COMMITTED la instantánea de la transacción
  -- puede ser anterior a un programa que otra transacción ya confirmó, así que "no se ve" no prueba "no existe".
  -- En vez de adivinar, se rechaza de forma explícita y se deja el dato intacto.
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception using errcode = 'P0001', message = 'GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED',
      detail = 'La escritura de custom_macros o food_preferences solo se admite en READ COMMITTED (nivel de PostgREST).',
      hint = 'Repite la escritura en una transacción READ COMMITTED.';
  end if;
  return new;
end;
$function$;

-- SECURITY DEFINER: quien activa el programa (coach asignado o RPC) puede no tener permiso de UPDATE sobre la fila.
create function private.lock_athlete_for_program()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  if new.service_focus in ('NUTRITION', 'BOTH') then
    perform 1 from public.athletes_profile a where a.id = new.athlete_id for share;
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_athlete_legacy_nutrition() from public, anon, authenticated;
revoke all on function private.lock_athlete_for_program() from public, anon, authenticated;

create trigger trg_guard_athlete_legacy_nutrition
  before update of custom_macros, food_preferences on public.athletes_profile
  for each row execute function private.guard_athlete_legacy_nutrition();

create trigger trg_lock_athlete_for_program
  before insert or update of athlete_id, service_focus on public.athlete_programs
  for each row execute function private.lock_athlete_for_program();

-- PROPUESTA (no aplicada en ningún entorno remoto). F5: coexistencia de nutrición heredada y versionada.
-- Revisión 2 (13 noviembre 2026): decisiones de producto incorporadas y carrera de concurrencia cerrada.
--
-- Problema: con un programa de nutrición, el atleta ve solo el plan versionado, pero el servidor deja que el coach
-- (EVOLUCION o ELITE asignado) o el propio atleta sigan escribiendo athletes_profile.custom_macros y
-- food_preferences. Esas escrituras se confirman y el atleta nunca las ve.
--
-- Regla: mientras el atleta tenga algún programa con service_focus NUTRITION o BOTH (en cualquier estado, también
-- vencido o cancelado, igual que la puerta de ElArquitecto), el navegador no puede cambiar custom_macros ni
-- food_preferences. Sin programa de nutrición no cambia nada.
-- NO se congela coach_customizations: las alertas generales, las herramientas y la gráfica siguen siendo del coach y
-- siguen mostrándose al atleta con programa. (Revisión 1 congelaba las alertas; las alertas no tienen ninguna marca
-- que las ligue al calendario heredado, así que no hay forma fiable de separarlas y se conservan todas.)
-- El Super Admin desde el navegador queda sujeto a la misma regla; no hay excepción implícita.
--
-- Carrera (activar un programa mientras otra sesión escribe lo heredado): un trigger BEFORE INSERT/UPDATE en
-- athlete_programs toma FOR SHARE sobre la fila del atleta. La escritura heredada ya tiene bloqueada esa fila cuando
-- corre su trigger (PostgreSQL bloquea la fila antes de ejecutar los triggers BEFORE ROW), así que:
--   * si la escritura heredada va primero, la activación del programa espera a que ella confirme;
--   * si la activación va primero, la escritura heredada espera, y al reanudarse su trigger ve el programa
--     (la función de comprobación es VOLATILE para tomar una instantánea nueva) y la rechaza.
-- Garantía acotada a READ COMMITTED (el nivel por defecto de PostgREST). Con REPEATABLE READ o SERIALIZABLE la
-- instantánea de la transacción no vería el programa; el navegador no puede elegir ese nivel.
--
-- Tablas: public.athletes_profile (solo un trigger; sin cambios de columnas, datos, RLS ni privilegios de tabla) y
-- public.athlete_programs (solo un trigger de bloqueo; sin cambios de columnas ni datos). Funciones nuevas en el
-- esquema private. No borra, migra ni importa datos.
-- Contextos de confianza (postgres, service_role, supabase_admin) quedan exentos de la regla de escritura, igual que
-- en private.guard_athlete_profile_authority; ahí podrán vivir la futura importación o el cutover. El bloqueo de la
-- fila en athlete_programs se toma siempre.
--
-- Pendiente de decisión antes de aplicar: ver docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md (secciones F5).
-- Para aplicar tras la aprobación: git mv a supabase/migrations con el mismo nombre y seguir el flujo de despliegue.
--
-- Reversión:
--   drop trigger trg_guard_athlete_legacy_nutrition on public.athletes_profile;
--   drop trigger trg_lock_athlete_for_program on public.athlete_programs;
--   drop function private.guard_athlete_legacy_nutrition();
--   drop function private.lock_athlete_for_program();
--   drop function private.athlete_has_nutrition_program(uuid);

-- VOLATILE a propósito: una función STABLE usaría la instantánea de la sentencia que la llama y no vería un
-- programa confirmado mientras la escritura esperaba el bloqueo.
create function private.athlete_has_nutrition_program(p_athlete_id uuid)
returns boolean
language sql volatile security definer set search_path = ''
as $function$
  select exists (
    select 1 from public.athlete_programs p
    where p.athlete_id = p_athlete_id and p.service_focus in ('NUTRITION', 'BOTH')
  );
$function$;

create function private.guard_athlete_legacy_nutrition()
returns trigger
language plpgsql set search_path = ''
as $function$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  -- Solo importa si cambia contenido heredado de nutrición.
  if new.custom_macros is not distinct from old.custom_macros
     and new.food_preferences is not distinct from old.food_preferences then
    return new;
  end if;

  if private.athlete_has_nutrition_program(old.id) then
    raise exception using errcode = 'P0001', message = 'GENESIS_NUTRITION_LEGACY_FROZEN';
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

revoke all on function private.athlete_has_nutrition_program(uuid) from public, anon, authenticated;
revoke all on function private.guard_athlete_legacy_nutrition() from public, anon, authenticated;
revoke all on function private.lock_athlete_for_program() from public, anon, authenticated;
-- El trigger de escritura se ejecuta con los privilegios de quien actualiza y consulta el programa mediante esta función.
grant execute on function private.athlete_has_nutrition_program(uuid) to authenticated;

create trigger trg_guard_athlete_legacy_nutrition
  before update of custom_macros, food_preferences on public.athletes_profile
  for each row execute function private.guard_athlete_legacy_nutrition();

create trigger trg_lock_athlete_for_program
  before insert or update of athlete_id, service_focus on public.athlete_programs
  for each row execute function private.lock_athlete_for_program();

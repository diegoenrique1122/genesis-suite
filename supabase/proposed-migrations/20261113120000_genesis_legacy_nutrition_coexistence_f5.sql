-- PROPUESTA (no aplicada en ningún entorno remoto). F5: coexistencia de nutrición heredada y versionada.
--
-- Problema: con un programa de nutrición, el atleta ve solo el plan versionado, pero el servidor deja que el coach
-- (EVOLUCION o ELITE asignado) o el propio atleta sigan escribiendo athletes_profile.custom_macros,
-- food_preferences y coach_customizations. Esas escrituras se confirman y el atleta nunca las ve.
--
-- Regla: mientras el atleta tenga algún programa con service_focus NUTRITION o BOTH (en cualquier estado, igual que la
-- puerta de ElArquitecto), el navegador no puede cambiar custom_macros ni food_preferences, ni las claves de
-- coach_customizations distintas de tools y chart (las alertas tampoco se muestran con programa; las herramientas
-- y la gráfica sí). Sin programa de nutrición no cambia nada.
--
-- Tablas: public.athletes_profile (solo un trigger BEFORE UPDATE; no cambia columnas, datos, RLS ni privilegios de
-- tabla) y lectura de public.athlete_programs. Funciones nuevas en el esquema private. No borra, migra ni importa datos.
-- Contextos de confianza (postgres, service_role, supabase_admin) quedan exentos, igual que en
-- private.guard_athlete_profile_authority; ahí podrán vivir la futura importación o el cutover.
--
-- Pendiente de decisión antes de aplicar: ver docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md (sección F5 coexistencia).
-- Para aplicar tras la aprobación: git mv a supabase/migrations con el mismo nombre y seguir el flujo de despliegue.
--
-- Reversión:
--   drop trigger trg_guard_athlete_legacy_nutrition on public.athletes_profile;
--   drop function private.guard_athlete_legacy_nutrition();
--   drop function private.athlete_has_nutrition_program(uuid);

create function private.athlete_has_nutrition_program(p_athlete_id uuid)
returns boolean
language sql stable security definer set search_path = ''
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

  -- Solo importa si cambia contenido heredado de nutrición. Las herramientas y la gráfica del coach siguen visibles
  -- con programa, así que sus claves quedan fuera de la comparación.
  if new.custom_macros is not distinct from old.custom_macros
     and new.food_preferences is not distinct from old.food_preferences
     and (coalesce(new.coach_customizations, '{}'::jsonb) - 'tools' - 'chart')
         is not distinct from (coalesce(old.coach_customizations, '{}'::jsonb) - 'tools' - 'chart')
  then
    return new;
  end if;

  if private.athlete_has_nutrition_program(old.id) then
    raise exception using errcode = 'P0001', message = 'GENESIS_NUTRITION_LEGACY_FROZEN';
  end if;
  return new;
end;
$function$;

revoke all on function private.athlete_has_nutrition_program(uuid) from public, anon, authenticated;
revoke all on function private.guard_athlete_legacy_nutrition() from public, anon, authenticated;
-- El trigger se ejecuta con los privilegios de quien actualiza y consulta el programa mediante esta función.
grant execute on function private.athlete_has_nutrition_program(uuid) to authenticated;

create trigger trg_guard_athlete_legacy_nutrition
  before update of custom_macros, food_preferences, coach_customizations on public.athletes_profile
  for each row execute function private.guard_athlete_legacy_nutrition();

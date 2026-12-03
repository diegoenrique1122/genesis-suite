// The caller supplies the authenticated client. RLS remains the authority.
export async function loadCoachSettings(client, userId) {
  if (!userId) throw new Error('No se pudo identificar la sesión del coach.');
  const profile = await client.from('coaches_profile').select('*')
    .eq('user_id', userId).single();
  if (profile.error) throw profile.error;
  if (!profile.data?.id) throw new Error('No se encontró el perfil del coach.');

  const coach = profile.data;
  const [settings, preferences, referredCoaches] = await Promise.all([
    client.from('super_admin_settings').select('*').eq('id', 1).maybeSingle(),
    client.from('user_preferences')
      .select('preferred_locale, preferred_unit_system, coach_admin_unit_system')
      .eq('user_id', userId).maybeSingle(),
    readReferredCoaches(client),
  ]);
  for (const result of [settings, preferences]) {
    if (result.error) throw result.error;
  }
  return {
    coach,
    globalSettings: settings.data,
    preferences: preferences.data,
    referredCoaches,
  };
}

/**
 * F4 · Coaches referidos con la capacidad CANÓNICA de F0 (public.genesis_referred_coaches: atletas activos según
 * private.genesis_coach_active_athlete_count y tope del plan 5/15/149). Las columnas heredadas
 * coaches_profile.active_clients_count y max_clients_limit ya no tienen lectores en la interfaz.
 */
export async function readReferredCoaches(client) {
  const { data, error } = await client.rpc('genesis_referred_coaches');
  if (error) throw error;
  return (Array.isArray(data) ? data : [])
    .map((row) => ({
      id: row.id,
      full_name: row.full_name,
      b2b_plan: row.plan,
      created_at: row.created_at,
      active_athletes: Number(row.active_athletes) || 0,
      athlete_limit: row.limit == null ? null : Number(row.limit),
    }))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

export function coachRegistrationLink(origin) {
  // RegisterCoach does not consume a referral query parameter.
  return new URL('/register/coach', origin).href;
}

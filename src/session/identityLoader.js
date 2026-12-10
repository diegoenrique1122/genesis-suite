// F7.2b · Identidad canónica de una sesión, leída UNA vez por generación y compartida por Login, las rutas protegidas, el tema
// y el idioma. Mismas fuentes y compuertas que la ruta protegida de antes (users_master es la fuente del rol y del estado);
// el perfil de coach añade las columnas de marca que el tema ya leía, así la marca propia del coach no necesita otra lectura.

export const IDENTITY_COLUMNS = 'id, role, account_status, is_chat_banned';
export const COACH_COLUMNS = 'id, user_id, full_name, b2b_plan, subscription_tier, theme_id, brand_logo_url, watermark_opacity, watermark_size, instagram_handle';
export const ATHLETE_COLUMNS = 'id, user_id, coach_id, full_name, b2c_plan, gender, selected_app_single, is_onboarded';

const COACH_ROLES = new Set(['COACH', 'SUPER_ADMIN']);
const ATHLETE_ROLES = new Set(['ATHLETE', 'COACH', 'SUPER_ADMIN']);

/** Lee la identidad y los perfiles operacionales (en paralelo). Lanza si falta la identidad o falla una lectura. */
export async function loadIdentityBundle(client, userId) {
  const { data: identity, error: identityError } = await client
    .from('users_master')
    .select(IDENTITY_COLUMNS)
    .eq('id', userId)
    .maybeSingle();
  if (identityError || !identity) throw identityError || new Error('Genesis Identity no encontrada.');

  const [coach, athlete] = await Promise.all([
    COACH_ROLES.has(identity.role)
      ? client.from('coaches_profile').select(COACH_COLUMNS).eq('user_id', userId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    ATHLETE_ROLES.has(identity.role)
      ? client.from('athletes_profile').select(ATHLETE_COLUMNS).eq('user_id', userId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (coach.error) throw coach.error;
  if (athlete.error) throw athlete.error;
  return { identity, coachProfile: coach.data ?? null, athleteProfile: athlete.data ?? null };
}

/** Pantalla inicial de cada rol (la misma de antes). */
export function getHomeForRole(role) {
  if (role === 'SUPER_ADMIN') return '/super-admin';
  if (role === 'COACH') return '/coach';
  if (role === 'ATHLETE') return '/client';
  return '/';
}

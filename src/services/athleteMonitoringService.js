import { supabase } from '../supabaseClient';

export async function readAthleteMonitoring({ athleteId, userId, limit }) {
  const [manual, wearable] = await Promise.all([
    supabase.from('daily_logs')
      .select('log_date, compliance_score, habits_data, created_at')
      .eq('user_id', userId)
      .order('log_date', { ascending: false })
      .limit(limit),
    supabase.from('athlete_daily_metrics')
      .select('date, steps, sleep_hours, hrv, rhr, created_at')
      .eq('athlete_id', athleteId)
      .order('date', { ascending: false })
      .limit(limit),
  ]);

  return { manual, wearable };
}

// F3: la vista del coach lee Disciplina con public.genesis_discipline (RANGE); la telemetría sigue leyéndose aquí, aparte y
// nunca fusionada con el autorreporte.
export async function readAthleteWearable({ athleteId, limit }) {
  return supabase.from('athlete_daily_metrics')
    .select('date, steps, sleep_hours, hrv, rhr, created_at')
    .eq('athlete_id', athleteId)
    .order('date', { ascending: false })
    .limit(limit);
}

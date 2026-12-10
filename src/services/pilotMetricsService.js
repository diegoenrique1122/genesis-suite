// F6.3 · Eventos mínimos del piloto con el cliente de la sesión. La lógica está en utils/pilotMetricEvents.js.
import { supabase } from '../supabaseClient';
import { sendPilotMetric } from '../utils/pilotMetricEvents.js';

export { createActiveTimer, pilotMetricArgs } from '../utils/pilotMetricEvents.js';

export function recordPilotMetric(kind, values = {}, client = supabase) {
  sendPilotMetric(client, kind, values);
}

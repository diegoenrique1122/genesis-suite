// F6.3 · Aplica una sola vez, en la primera sesión, la elección de correo hecha en el alta (casillas sin marcar por defecto).
// No pinta nada y nunca bloquea la entrada: si falla, se reintenta en la siguiente sesión.
import { useEffect } from 'react';
import { supabase } from '../supabaseClient';
import { applySignupEmailChoice } from '../services/emailPreferencesService.js';

export default function SignupEmailConsentSync() {
  useEffect(() => {
    let active = true;
    let running = false;
    const sync = async (session) => {
      if (!active || running || !session?.user?.user_metadata?.genesis_email_signup) return;
      running = true;
      try { await applySignupEmailChoice(session); } finally { running = false; }
    };
    supabase.auth.getSession().then(({ data }) => { void sync(data.session); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN') queueMicrotask(() => { void sync(session); });
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);
  return null;
}

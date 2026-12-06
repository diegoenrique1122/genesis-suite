import { uiText } from '../i18n/interfaceText.js';
import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Loader2, Mail, Lock } from 'lucide-react';
import LocaleToggle from '../components/LocaleToggle';
import { useLocale } from '../contexts/LocaleContext';
import { isCoachAthleteInvitationsEnabled, readInviteFromSearch, stashInviteCode } from '../utils/invitationFlags';
import SignupEmailChoices from '../components/SignupEmailChoices';
import { signupEmailMetadata } from '../services/emailPreferencesService.js';

export default function RegisterAthlete() {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLocale();
  const [hasInvite] = useState(() => isCoachAthleteInvitationsEnabled() && Boolean(readInviteFromSearch(location.search)));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [emailChoices, setEmailChoices] = useState({ coachFollowUp: false, articlesOffers: false });

  // Enlace de invitación (compuerta F1.4): el código pasa a sessionStorage y se retira de la URL; nunca se escribe en registros.
  useEffect(() => {
    if (!isCoachAthleteInvitationsEnabled()) return;
    const inviteCode = readInviteFromSearch(location.search);
    if (!inviteCode) return;
    stashInviteCode(inviteCode);
    navigate(location.pathname, { replace: true });
  }, [location.pathname, location.search, navigate]);

  const handleRegister = async (event) => {
    event.preventDefault();
    setLoading(true);

    try {
      const { data, error: authError } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: { data: { genesis_registration_type: 'ATHLETE', ...signupEmailMetadata({ audience: 'B2B2C', ...emailChoices, locale }) } },
      });

      if (authError) throw authError;
      if (!data?.user) throw new Error(t('invalidIdentity'));

      if (data.session) {
        navigate('/client/onboarding');
        return;
      }

      alert(t('accountCreatedVerify'));
      navigate('/');
    } catch (error) {
      console.error('Genesis Athlete Registration:', error);
      alert(t('errorPrefix') + error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="genesis-public-auth min-h-screen bg-[#0a0a0a] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#111] border border-neutral-800 rounded-3xl p-8 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500 opacity-5 rounded-full blur-3xl pointer-events-none -translate-y-1/2 translate-x-1/3" />
        <div className="absolute right-6 top-6"><LocaleToggle /></div>
        <div className="flex flex-col items-center mb-8 relative z-10">
          <img src="/genesis-transformation.svg" alt={uiText("Genesis OS", locale)} className="w-16 h-16 mb-4" />
          <h1 className="text-2xl font-black text-white uppercase tracking-widest text-center">{t('athletePortal')}</h1>
          <p className="text-xs text-neutral-500 font-mono mt-2 text-center">{t('athleteRegistrationSubtitle')}</p>
        </div>
        {hasInvite && (
          <p data-testid="invite-notice" className="relative z-10 mb-4 text-center text-[11px] text-amber-400">{uiText("Tu coach te envió una invitación. Regístrate con el mismo correo al que te la envió; después la usaremos automáticamente.", locale)}</p>
        )}
        <form onSubmit={handleRegister} className="space-y-4 relative z-10">
          <div>
            <label className="text-[10px] uppercase font-bold text-neutral-500 mb-1 block">{t('email')}</label>
            <div className="relative"><Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600" size={16} /><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required className="w-full bg-black border border-neutral-800 rounded-xl pl-10 pr-4 py-3 text-sm text-white focus:border-amber-500 outline-none transition-colors" placeholder={uiText("athlete@example.com", locale)} /></div>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-neutral-500 mb-1 block">{t('password')}</label>
            <div className="relative"><Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600" size={16} /><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength="6" className="w-full bg-black border border-neutral-800 rounded-xl pl-10 pr-4 py-3 text-sm text-white focus:border-amber-500 outline-none transition-colors" placeholder="........" /></div>
          </div>
          <SignupEmailChoices audience="B2B2C" value={emailChoices} onChange={setEmailChoices} />
          <button type="submit" disabled={loading} className="w-full bg-amber-500 text-black font-black uppercase tracking-widest text-xs py-4 rounded-xl hover:opacity-90 transition-opacity flex justify-center mt-6">{loading ? <Loader2 size={16} className="animate-spin" /> : t('createAndContinue')}</button>
        </form>
        <div className="mt-6 text-center border-t border-neutral-800 pt-6 relative z-10"><Link to="/" className="text-[10px] font-mono text-neutral-500 hover:text-white uppercase transition-colors">&larr; {t('existingAccount')}</Link></div>
      </div>
    </div>
  );
}

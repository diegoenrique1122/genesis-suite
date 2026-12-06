import GenesisLoading from '../components/GenesisLoading';
import { useLocation } from 'react-router-dom';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { shouldReloadOnAuthEvent } from '../utils/authReloadPolicy.js';
import { buildSemanticTokens } from '../utils/themeTokens.js';

const ThemeContext = createContext();

const THEME_PRESETS = {
  dark: {
    brandColor: '#dfff00',
    bgColor: '#0a0a0a',
    cardColor: '#111111',
    borderColor: '#262626',
    textColor: '#ffffff',
  },
  midnight: {
    brandColor: '#60a5fa',
    bgColor: '#050B14',
    cardColor: '#0A192F',
    borderColor: '#1e3a5f',
    textColor: '#eff6ff',
  },
  crimson: {
    brandColor: '#ef4444',
    bgColor: '#1a0505',
    cardColor: '#2a0808',
    borderColor: '#5f1d1d',
    textColor: '#fef2f2',
  },
  cyberpunk: {
    brandColor: '#22d3ee',
    bgColor: '#0d0221',
    cardColor: '#1a053a',
    borderColor: '#6b21a8',
    textColor: '#fdf2f8',
  },
  emerald: {
    brandColor: '#34d399',
    bgColor: '#021810',
    cardColor: '#042f1f',
    borderColor: '#14532d',
    textColor: '#ecfdf5',
  },
  light: {
    brandColor: '#2563eb',
    bgColor: '#f5f5f5',
    cardColor: '#ffffff',
    borderColor: '#d4d4d4',
    textColor: '#171717',
  },
};

const DEFAULT_THEME = {
  appearanceReady: false,
  role: null,
  signatureReady: false,
  showPlatformSignature: true,
  coachBrandName: '',
  eliteBrand: false,
  themeId: 'dark',
  branded: false,
  ...THEME_PRESETS.dark,
  logoUrl: null,
  watermarkText: '',
  watermarkOpacity: 10,
  watermarkSize: 50,
};

const clamp = (value, minimum, maximum, fallback) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, number));
};

export default function ThemeProviderComponent({ children }) {
  const [storedTheme, setTheme] = useState(DEFAULT_THEME);
  const { pathname } = useLocation();
  const publicAccess = pathname === '/' || pathname.startsWith('/register/');
  const theme = publicAccess ? DEFAULT_THEME : storedTheme;

  const request = useRef(0);
  const loadedIdentity = useRef(undefined);
  const loadTheme = useCallback(async (session) => {
    const ticket = ++request.current;
    const identity = session?.user?.id || null;
    if (loadedIdentity.current !== identity) {
      loadedIdentity.current = identity;
      setTheme(current => ({ ...current, appearanceReady: false }));
    }
    const apply = (value) => { if (ticket === request.current) setTheme({ ...value, appearanceReady: true }); };
    try {
      if (!session) {
        apply(DEFAULT_THEME);
        return;
      }

      const { data: userMaster, error: roleError } = await supabase
        .from('users_master')
        .select('role')
        .eq('id', session.user.id)
        .single();

      if (roleError || !userMaster) {
        apply(DEFAULT_THEME);
        return;
      }

      let coachData = null;

      if (userMaster.role === 'COACH') {
        const { data, error } = await supabase
          .from('coaches_profile')
          .select('full_name, b2b_plan, theme_id, brand_logo_url, watermark_opacity, watermark_size, instagram_handle')
          .eq('user_id', session.user.id)
          .maybeSingle();

        if (!error) coachData = data;
      } else if (userMaster.role === 'ATHLETE') {
        const { data: athlete, error: athleteError } = await supabase
          .from('athletes_profile')
          .select('coach_id')
          .eq('user_id', session.user.id)
          .maybeSingle();

        if (!athleteError && athlete?.coach_id) {
          const { data, error } = await supabase
            .from('coaches_profile')
            .select('full_name, b2b_plan, theme_id, brand_logo_url, watermark_opacity, watermark_size, instagram_handle')
            .eq('id', athlete.coach_id)
            .maybeSingle();

          if (!error) coachData = data;
        }
      }

      const isAdmin = userMaster.role === 'SUPER_ADMIN';
      const branded = true;
      const eliteBrand = !isAdmin && coachData?.b2b_plan === 'ELITE';
      let inheritedBrand = coachData;
      if (!eliteBrand) {
        const { data, error } = await supabase.from('super_admin_settings')
          .select('watermark_url, watermark_opacity, watermark_size, instagram_handle').eq('id', 1).maybeSingle();
        if (error) throw error;
        inheritedBrand = data ? { ...data, brand_logo_url: data.watermark_url } : null;
      }
      const themeId = isAdmin ? localStorage.getItem('genesis_admin_theme') || 'dark' : eliteBrand ? coachData?.theme_id || 'dark' : 'dark';
      const preset = THEME_PRESETS[themeId] || THEME_PRESETS.dark;

      const signature = await supabase.rpc('genesis_platform_signature');
      const shortcut = await supabase.rpc('genesis_coach_shortcut');
      if (signature.error) throw signature.error;
      apply({
        role: userMaster.role,
        signatureReady: true,
        showPlatformSignature: signature.data?.visible !== false,
        shortcut: shortcut.error ? null : shortcut.data,
        eliteBrand,
        coachBrandName: eliteBrand ? coachData?.full_name || '' : '',
        themeId,
        branded,
        ...preset,
        logoUrl: inheritedBrand?.brand_logo_url || null,
        watermarkText: inheritedBrand?.instagram_handle || '',
        watermarkOpacity: clamp(
          inheritedBrand?.watermark_opacity,
          0,
          100,
          DEFAULT_THEME.watermarkOpacity
        ),
        watermarkSize: clamp(
          inheritedBrand?.watermark_size,
          10,
          150,
          DEFAULT_THEME.watermarkSize
        ),
      });
    } catch (err) {
      console.error('Error cargando ThemeContext:', err);
      apply(DEFAULT_THEME);
    }
  }, []);

  const refreshTheme = useCallback(async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    await loadTheme(data.session);
  }, [loadTheme]);

  const setAdminTheme = useCallback((themeId) => {
    if (storedTheme.role !== 'SUPER_ADMIN' || !THEME_PRESETS[themeId]) return;
    localStorage.setItem('genesis_admin_theme', themeId);
    setTheme(current => ({ ...current, themeId, ...THEME_PRESETS[themeId] }));
  }, [storedTheme.role]);

  useEffect(() => {
    const requests = request;
    void refreshTheme();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!shouldReloadOnAuthEvent(event, session?.user?.id, loadedIdentity.current)) return;
      queueMicrotask(() => { void loadTheme(session); });
    });
    const refreshVisible = () => { if (document.visibilityState === 'visible') void refreshTheme(); };
    const refreshStorage = event => { if (event.key === 'genesis_admin_theme') refreshVisible(); };
    window.addEventListener('storage', refreshStorage);
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    const timer = window.setInterval(refreshVisible, 60000);
    return () => {
      requests.current++;
      subscription.unsubscribe();
      window.removeEventListener('storage', refreshStorage);
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.clearInterval(timer);
    };
  }, [loadTheme, refreshTheme]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--primary-color', theme.brandColor);
    root.style.colorScheme = theme.themeId === 'light' ? 'light' : 'dark';
  }, [theme.brandColor, theme.themeId]);

  // F7.1: tokens semánticos (tinta del acento, texto atenuado, avisos) derivados del preajuste vigente y verificados ≥ 4,5:1
  // sobre su fondo y su tarjeta. Sin campos persistentes nuevos: solo se calculan a partir de la configuración actual.
  const semanticTokens = buildSemanticTokens(theme);
  const themeVariables = {
    '--genesis-accent': theme.brandColor,
    ...semanticTokens,
    '--genesis-surface-raised': theme.cardColor,
    '--genesis-bg': theme.bgColor,
    '--genesis-surface': theme.cardColor,
    '--genesis-border': theme.borderColor,
    '--genesis-text': theme.textColor,
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        refreshTheme,
        setAdminTheme,
      }}
    >
      <div
        className="genesis-theme-root relative z-10 w-full min-h-screen"
        data-theme-id={theme.themeId}
        data-brand-theme={!publicAccess}
        data-public-access={publicAccess}
        style={{ ...themeVariables, backgroundColor: theme.bgColor, color: theme.textColor }}
      >
        <style>{`
          .genesis-theme-root .genesis-surface { background-color: var(--genesis-surface) !important; }
          .genesis-theme-root .genesis-bg { background-color: var(--genesis-bg) !important; }
          .genesis-theme-root .genesis-border { border-color: var(--genesis-border) !important; }
          .genesis-theme-root[data-theme-id="light"] .text-white { color: var(--genesis-text) !important; }
          .genesis-theme-root[data-theme-id="light"] .text-neutral-300 { color: #404040 !important; }
          .genesis-theme-root[data-theme-id="light"] .text-neutral-400,
          .genesis-theme-root[data-theme-id="light"] .text-neutral-500 { color: #525252 !important; }
        `}</style>
        {theme.logoUrl ? (
          <div
            data-testid="brand-watermark" className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden"
            style={{ opacity: theme.watermarkOpacity / 100 }}
          >
            <img
              src={theme.logoUrl}
              alt=""
              aria-hidden="true"
              className="max-h-[80vh] object-contain blur-[1px] drop-shadow-2xl"
              style={{ width: `${theme.watermarkSize}%` }}
            />
          </div>
        ) : theme.watermarkText ? (
          <div
            data-testid="brand-watermark" className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden"
            style={{ opacity: theme.watermarkOpacity / 100 }}
          >
            <div className="select-none whitespace-nowrap text-[15vw] font-black text-white/50 -rotate-45">
              {theme.watermarkText}
            </div>
          </div>
        ) : null}
        <div className="genesis-theme-content relative z-10 min-h-screen">{!publicAccess && !theme.appearanceReady ? <div className="min-h-screen grid place-items-center"><GenesisLoading /></div> : children}</div>
      </div>
    </ThemeContext.Provider>
  );
}

export const ThemeProvider = ThemeProviderComponent;
// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => useContext(ThemeContext);

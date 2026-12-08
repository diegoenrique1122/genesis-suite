import { useLocation } from 'react-router-dom';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { buildSemanticTokens } from '../utils/themeTokens.js';
import { normalizeInstagramHandle } from '../utils/instagramHandle.js';
import { sessionStore, useSessionState, whenIdentityReady } from '../session/sessionStore.js';
import { BootTask } from '../components/session/BootIndicator.jsx';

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
  // F7.2b: marca Élite del coach (propio o asignado) e Instagram validado de esa marca; null fuera de Élite.
  brandCoachId: null,
  brandInstagram: null,
};

const BRAND_COLUMNS = 'id, full_name, b2b_plan, theme_id, brand_logo_url, watermark_opacity, watermark_size, instagram_handle';

const clamp = (value, minimum, maximum, fallback) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, number));
};

// F7.2b: el tema ya no escucha Auth por su cuenta ni relee el rol. Toma la identidad compartida de la sesión (una lectura por
// generación: la marca propia del coach llega en ese mismo perfil) y se reinicia al cambiar de generación, así nunca reutiliza
// la marca de una sesión anterior. Las recargas de siempre (foco, visibilidad, intervalo y tema del administrador en otra
// pestaña) releen solo la marca: el perfil del coach o, para el atleta, su coach asignado (detecta reasignaciones y bajadas de
// plan), la configuración global si no es Élite, la firma y el acceso.
export default function ThemeProviderComponent({ children }) {
  const session = useSessionState();
  const [stored, setStored] = useState({ generation: null, theme: DEFAULT_THEME });
  const { pathname } = useLocation();
  const publicAccess = pathname === '/' || pathname.startsWith('/register/');
  const sessionTheme = stored.generation === session.generation ? stored.theme : DEFAULT_THEME;
  const theme = publicAccess ? DEFAULT_THEME : sessionTheme;

  const request = useRef(0);
  const loaded = useRef(null);
  const refreshing = useRef(null);

  const loadTheme = useCallback(async ({ refresh = false } = {}) => {
    const snapshot = sessionStore.getState();
    const generation = snapshot.generation;
    const ticket = ++request.current;
    const apply = (value) => {
      if (ticket !== request.current || sessionStore.getState().generation !== generation) return;
      loaded.current = generation;
      setStored({ generation, theme: { ...value, appearanceReady: true } });
    };
    try {
      if (snapshot.status !== 'signed-in') {
        apply(DEFAULT_THEME);
        return;
      }
      const bundle = await whenIdentityReady();
      if (!bundle) {
        apply(DEFAULT_THEME);
        return;
      }
      const role = bundle.identity.role;
      let coachData = null;

      if (role === 'COACH') {
        if (refresh) {
          const { data, error } = await supabase.from('coaches_profile').select(BRAND_COLUMNS).eq('user_id', snapshot.userId).maybeSingle();
          if (!error) coachData = data;
        } else {
          coachData = bundle.coachProfile;
        }
      } else if (role === 'ATHLETE') {
        let coachId = bundle.athleteProfile?.coach_id ?? null;
        if (refresh) {
          const { data: athlete, error: athleteError } = await supabase.from('athletes_profile').select('coach_id').eq('user_id', snapshot.userId).maybeSingle();
          coachId = athleteError ? null : athlete?.coach_id ?? null;
        }
        if (coachId) {
          const { data, error } = await supabase.from('coaches_profile').select(BRAND_COLUMNS).eq('id', coachId).maybeSingle();
          if (!error) coachData = data;
        }
      }

      const isAdmin = role === 'SUPER_ADMIN';
      const branded = true;
      const eliteBrand = !isAdmin && coachData?.b2b_plan === 'ELITE';
      const [settings, signature, shortcut] = await Promise.all([
        eliteBrand
          ? Promise.resolve({ data: null, error: null })
          : supabase.from('super_admin_settings').select('watermark_url, watermark_opacity, watermark_size, instagram_handle').eq('id', 1).maybeSingle(),
        supabase.rpc('genesis_platform_signature'),
        supabase.rpc('genesis_coach_shortcut'),
      ]);
      if (settings.error) throw settings.error;
      if (signature.error) throw signature.error;
      const inheritedBrand = eliteBrand ? coachData : settings.data ? { ...settings.data, brand_logo_url: settings.data.watermark_url } : null;
      const themeId = isAdmin ? localStorage.getItem('genesis_admin_theme') || 'dark' : eliteBrand ? coachData?.theme_id || 'dark' : 'dark';
      const preset = THEME_PRESETS[themeId] || THEME_PRESETS.dark;
      const instagram = eliteBrand ? normalizeInstagramHandle(coachData?.instagram_handle) : null;

      apply({
        role,
        signatureReady: true,
        showPlatformSignature: signature.data?.visible !== false,
        shortcut: shortcut.error ? null : shortcut.data,
        eliteBrand,
        coachBrandName: eliteBrand ? coachData?.full_name || '' : '',
        themeId,
        branded,
        ...preset,
        logoUrl: inheritedBrand?.brand_logo_url || null,
        // F7.2b: el Instagram del coach ya no se pinta como texto de fondo; se muestra en la tarjeta de marca del portal del
        // atleta y en el pie de sus PDF. El texto de fondo global de Super Admin para marcas no Élite no cambia.
        watermarkText: eliteBrand ? '' : inheritedBrand?.instagram_handle || '',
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
        brandCoachId: eliteBrand ? coachData?.id ?? null : null,
        brandInstagram: instagram?.ok ? instagram.value : null,
      });
    } catch (err) {
      console.error('Error cargando ThemeContext:', err);
      apply(DEFAULT_THEME);
    }
  }, []);

  /** Relectura de la marca de la sesión actual (una a la vez); se omite mientras la primera carga sigue en curso. */
  const refreshTheme = useCallback(async () => {
    if (loaded.current !== sessionStore.getState().generation) return;
    if (refreshing.current) return refreshing.current;
    refreshing.current = loadTheme({ refresh: true }).finally(() => { refreshing.current = null; });
    return refreshing.current;
  }, [loadTheme]);

  const setTheme = useCallback((update) => {
    setStored((current) => ({ ...current, theme: typeof update === 'function' ? update(current.theme) : update }));
  }, []);

  const setAdminTheme = useCallback((themeId) => {
    if (sessionTheme.role !== 'SUPER_ADMIN' || !THEME_PRESETS[themeId]) return;
    localStorage.setItem('genesis_admin_theme', themeId);
    setTheme(current => ({ ...current, themeId, ...THEME_PRESETS[themeId] }));
  }, [sessionTheme.role, setTheme]);

  /** Tras guardar el Instagram de la marca: actualiza la marca cargada sin otra petición. */
  const applyBrandInstagram = useCallback((coachId, handle) => {
    const result = normalizeInstagramHandle(handle);
    setTheme((current) => (current.eliteBrand && current.brandCoachId === coachId
      ? { ...current, brandInstagram: result.ok ? result.value : null }
      : current));
  }, [setTheme]);

  useEffect(() => {
    if (session.status === 'unknown') return;
    void loadTheme();
  }, [session.generation, session.status, loadTheme]);

  useEffect(() => {
    const requests = request;
    const refreshVisible = () => { if (document.visibilityState === 'visible') void refreshTheme(); };
    const refreshStorage = event => { if (event.key === 'genesis_admin_theme') refreshVisible(); };
    window.addEventListener('storage', refreshStorage);
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    const timer = window.setInterval(refreshVisible, 60000);
    return () => {
      requests.current++;
      window.removeEventListener('storage', refreshStorage);
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.clearInterval(timer);
    };
  }, [refreshTheme]);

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
        applyBrandInstagram,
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
        <div className="genesis-theme-content relative z-10 min-h-screen">{!publicAccess && !theme.appearanceReady ? <BootTask name="theme" /> : children}</div>
      </div>
    </ThemeContext.Provider>
  );
}

export const ThemeProvider = ThemeProviderComponent;
// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => useContext(ThemeContext);

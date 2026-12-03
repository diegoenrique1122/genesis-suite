// Destinos de alojamiento en Cloudflare Workers (solo assets estáticos, sin script de Worker).
// Configuración PÚBLICA y versionada: nombre del Worker, proyecto de Supabase, compuertas y clave pública VAPID.
// Nunca contiene claves privadas: la clave pública de Supabase llega en la compilación como variable
// VITE_SUPABASE_ANON_KEY (variable de compilación de Workers Builds o del entorno local), nunca desde Git.
//
// Revisión y producción son Workers distintos (wrangler.jsonc: nivel superior = producción `genesis-os`; `env.review` =
// revisión `genesis-os-review`, nombre que Workers Builds deriva como <name>-<entorno>), con directorios de salida distintos:
// cada uno publica solo lo que compiló su destino.

export const SUPABASE_REFS = Object.freeze({
  review: 'tmavvpogmyhecocmhrtz',
  production: 'kfcprkjhlcimdfcxputm',
});

// Compuertas de compilación conocidas. Ambas permanecen APAGADAS en los dos destinos: activarlas exige una decisión de
// producto explícita y un cambio revisado de este archivo (no una variable del panel).
export const BUILD_FLAGS = Object.freeze(['VITE_TRAINER_PRO_V2_WRITE', 'VITE_COACH_ATHLETE_INVITATIONS']);

// Clave PÚBLICA VAPID del proyecto original (la misma que netlify.toml publica para Netlify; una prueba unitaria comprueba que
// no divergen). La clave privada vive solo en los secretos de la función Edge de producción.
export const PRODUCTION_VAPID_PUBLIC_KEY =
  'BNer_NO3rGYWG_C3dKcLOKVSr3JHMYdwAsioqicGYAmAD0JUU8HZruy0YRaSzSvAgGAuzbGpk9_45UsSeJvvPq4';

export const TARGETS = Object.freeze({
  review: Object.freeze({
    key: 'review',
    worker: 'genesis-os-review',
    wranglerEnv: 'review',
    url: 'https://genesis-os-review.diegoenrique1122.workers.dev',
    supabaseRef: SUPABASE_REFS.review,
    outDir: 'dist-cloudflare/review',
    // Revisión: fuera de buscadores (cabecera X-Robots-Tag y robots.txt).
    indexable: false,
    // Revisión no tiene clave VAPID publicada en Git. Si se conoce la clave PÚBLICA del proyecto de revisión puede llegar como
    // VITE_GENESIS_VAPID_PUBLIC_KEY; sin ella la compilación no ofrece push (la bandeja interna y Realtime no dependen de esto).
    vapidPublicKey: null,
    vapidFromEnvironment: true,
    flags: Object.freeze({ VITE_TRAINER_PRO_V2_WRITE: 'false', VITE_COACH_ATHLETE_INVITATIONS: 'false' }),
    requireCleanTree: false,
  }),
  production: Object.freeze({
    key: 'production',
    worker: 'genesis-os',
    wranglerEnv: null,
    url: 'https://genesis-os.diegoenrique1122.workers.dev',
    supabaseRef: SUPABASE_REFS.production,
    outDir: 'dist-cloudflare/production',
    // Igual que Netlify: sin política de no indexación.
    indexable: true,
    vapidPublicKey: PRODUCTION_VAPID_PUBLIC_KEY,
    vapidFromEnvironment: false,
    flags: Object.freeze({ VITE_TRAINER_PRO_V2_WRITE: 'false', VITE_COACH_ATHLETE_INVITATIONS: 'false' }),
    requireCleanTree: true,
  }),
});

export const supabaseUrlFor = (ref) => `https://${ref}.supabase.co`;

export function resolveTarget(name) {
  const target = TARGETS[name];
  if (!target) throw new Error(`destino desconocido «${name}» (review | production)`);
  return target;
}

// Mismo criterio que src/utils/trainerProFlags.js (parseBuildFlag).
export const flagIsOn = (value) => typeof value === 'string' && value.trim().toLowerCase() === 'true';

const decodeJwtPayload = (token) => {
  try {
    const part = token.split('.')[1];
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
};

// Clasifica la clave pública recibida para la compilación. Nunca devuelve ni registra la clave.
export function classifyPublicKey(key, expectedRef) {
  if (typeof key !== 'string' || !key.trim()) return { ok: false, reason: 'falta VITE_SUPABASE_ANON_KEY' };
  const value = key.trim();
  if (/^sb_secret_/.test(value)) return { ok: false, reason: 'la clave es SECRETA (sb_secret_); el navegador solo recibe la pública' };
  if (/^sb_publishable_[\w-]+$/.test(value)) return { ok: true, kind: 'publishable', needsOnlineCheck: true };
  if (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) {
    const claims = decodeJwtPayload(value);
    if (!claims) return { ok: false, reason: 'clave JWT ilegible' };
    if (claims.role !== 'anon') return { ok: false, reason: `la clave JWT tiene rol «${claims.role}»; solo se admite «anon»` };
    if (claims.ref && claims.ref !== expectedRef) return { ok: false, reason: 'la clave JWT pertenece a otro proyecto de Supabase' };
    return { ok: true, kind: 'jwt-anon', needsOnlineCheck: !claims.ref };
  }
  return { ok: false, reason: 'formato de clave pública no reconocido' };
}

// Variables VITE_* que se entregan a Vite. Cualquier otra VITE_* del entorno se descarta: los módulos de compuertas
// incrustan el objeto import.meta.env completo y una variable ajena acabaría publicada (incidente VITE_GEMINI_API_KEY).
export function buildEnvironment(target, sourceEnv) {
  const env = {};
  for (const [name, value] of Object.entries(sourceEnv)) if (!name.startsWith('VITE_')) env[name] = value;
  const errors = [];
  const expectedUrl = supabaseUrlFor(target.supabaseRef);
  if (sourceEnv.VITE_SUPABASE_URL && sourceEnv.VITE_SUPABASE_URL.replace(/\/+$/, '') !== expectedUrl) {
    errors.push(`VITE_SUPABASE_URL no coincide con el destino ${target.key} (${target.supabaseRef})`);
  }
  env.VITE_SUPABASE_URL = expectedUrl;
  env.VITE_SUPABASE_ANON_KEY = sourceEnv.VITE_SUPABASE_ANON_KEY;
  for (const [flag, value] of Object.entries(target.flags)) {
    if (sourceEnv[flag] !== undefined && flagIsOn(sourceEnv[flag]) !== flagIsOn(value)) {
      errors.push(`${flag} del entorno contradice la configuración versionada del destino (${value})`);
    }
    env[flag] = value;
  }
  const vapidFromEnv = sourceEnv.VITE_GENESIS_VAPID_PUBLIC_KEY?.trim();
  if (target.vapidPublicKey) {
    if (vapidFromEnv && vapidFromEnv !== target.vapidPublicKey) errors.push('VITE_GENESIS_VAPID_PUBLIC_KEY del entorno no es la versionada');
    env.VITE_GENESIS_VAPID_PUBLIC_KEY = target.vapidPublicKey;
  } else if (target.vapidFromEnvironment && vapidFromEnv) {
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(vapidFromEnv)) errors.push('VITE_GENESIS_VAPID_PUBLIC_KEY no parece una clave pública VAPID');
    env.VITE_GENESIS_VAPID_PUBLIC_KEY = vapidFromEnv;
  }
  const dropped = Object.keys(sourceEnv).filter((name) => name.startsWith('VITE_') && !(name in env)).sort();
  return { env, errors, dropped };
}

export function headersFile(target) {
  const lines = [
    '# Generado por scripts/hosting/cloudflare-build.mjs. No editar a mano.',
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  X-Frame-Options: DENY',
  ];
  if (!target.indexable) lines.push('  X-Robots-Tag: noindex, nofollow');
  lines.push(
    // El service worker y la identificación de versión se revalidan siempre (sin copias antiguas).
    '/genesis-sw.js',
    '  Cache-Control: no-cache',
    '/version.json',
    '  Cache-Control: no-store',
  );
  return `${lines.join('\n')}\n`;
}

export const robotsFile = (target) => (target.indexable ? null : 'User-agent: *\nDisallow: /\n');

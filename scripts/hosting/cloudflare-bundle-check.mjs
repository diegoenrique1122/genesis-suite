// Comprobación de un paquete de Génesis OS para Cloudflare: destino correcto, compuertas efectivas, ausencia de secretos y de
// archivos que no deben publicarse. Funciones puras: sirven para el directorio compilado y para el paquete servido.
import { BUILD_FLAGS, SUPABASE_REFS, flagIsOn } from './cloudflare-targets.mjs';

const FORBIDDEN_FILE = [
  /(^|\/)\.env(\.|$)/i, /\.(sql|dump|bak|zip|tar|gz|7z|log|pem|key|p12)$/i, /(^|\/)_redirects$/, /\.map$/i,
  /(^|\/)(manifest|snapshot|history|preimage)\.json$/i,
];

const decodeJwtPayload = (token) => {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); } catch { return null; }
};

// Valor de una variable dentro de los objetos import.meta.env incrustados por Vite (p. ej. VITE_X:"false" o VITE_X:`false`).
export function inlinedEnvValues(text, name) {
  const values = [];
  const re = new RegExp(`${name}\\s*:\\s*(["'\`])((?:(?!\\1).)*)\\1`, 'g');
  for (const m of text.matchAll(re)) values.push(m[2]);
  return values;
}

/**
 * @param {{ name: string, text: string }[]} files  rutas relativas al directorio publicado y su contenido (texto)
 * @param {{ key: string, supabaseRef: string, vapidPublicKey: string|null, flags: Record<string,string> }} target
 * @param {{ expectVapid?: boolean|null }} [options]  null: no exigir ni prohibir la clave VAPID (revisión)
 */
export function checkBundle(files, target, options = {}) {
  const problems = [];
  const facts = {};
  const otherRefs = Object.values(SUPABASE_REFS).filter((ref) => ref !== target.supabaseRef);
  const js = files.filter((f) => f.name.endsWith('.js'));
  const allText = files.map((f) => f.text).join('\n');

  for (const f of files) if (FORBIDDEN_FILE.some((re) => re.test(f.name))) problems.push(`archivo no publicable: ${f.name}`);
  if (!files.some((f) => f.name === 'index.html')) problems.push('falta index.html');

  facts.supabaseHost = allText.includes(`${target.supabaseRef}.supabase.co`);
  if (!facts.supabaseHost) problems.push(`el paquete no apunta a ${target.supabaseRef}`);
  for (const ref of otherRefs) if (allText.includes(ref)) problems.push(`el paquete menciona otro proyecto de Supabase (${ref})`);

  // Secretos: claves de servicio, claves secretas nuevas, claves privadas y claves de Google (incidente Gemini).
  for (const m of allText.matchAll(/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g)) {
    const claims = decodeJwtPayload(m[0]);
    if (!claims) continue;
    if (claims.role && claims.role !== 'anon') problems.push(`JWT con rol «${claims.role}» en el paquete`);
    if (claims.ref && claims.ref !== target.supabaseRef) problems.push('JWT de otro proyecto en el paquete');
  }
  if (/sb_secret_[\w-]{8,}/.test(allText)) problems.push('clave secreta sb_secret_ en el paquete');
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(allText)) problems.push('clave privada PEM en el paquete');
  if (/AIza[0-9A-Za-z_-]{35}/.test(allText)) problems.push('clave de API de Google en el paquete');
  for (const name of ['VITE_GEMINI_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SERVICE_ROLE_KEY', 'VAPID_PRIVATE_KEY']) {
    if (allText.includes(name)) problems.push(`nombre de variable sensible en el paquete: ${name}`);
  }
  const publishable = new Set(allText.match(/sb_publishable_[\w-]{8,}/g) ?? []);
  if (publishable.size > 1) problems.push('más de una clave pública sb_publishable_ en el paquete');

  // Compuertas: valor efectivo en TODOS los objetos de entorno incrustados (ausente = apagada).
  facts.flags = {};
  for (const flag of BUILD_FLAGS) {
    const values = js.flatMap((f) => inlinedEnvValues(f.text, flag));
    const effective = values.some(flagIsOn);
    facts.flags[flag] = { occurrences: values.length, effective };
    const expected = flagIsOn(target.flags?.[flag]);
    if (effective !== expected) problems.push(`${flag} efectiva=${effective}, esperada=${expected}`);
  }
  // Variables de entorno incrustadas: solo las públicas previstas.
  const inlined = new Set();
  for (const f of js) for (const m of f.text.matchAll(/\b(VITE_[A-Z0-9_]+)\s*:/g)) inlined.add(m[1]);
  const allowed = new Set(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_GENESIS_VAPID_PUBLIC_KEY', ...BUILD_FLAGS]);
  facts.inlinedEnv = [...inlined].sort();
  for (const name of inlined) if (!allowed.has(name)) problems.push(`variable VITE no prevista incrustada: ${name}`);

  // Clave pública VAPID: la versionada del destino o, si no hay, cualquier valor incrustado de VITE_GENESIS_VAPID_PUBLIC_KEY.
  const vapidValues = js.flatMap((f) => inlinedEnvValues(f.text, 'VITE_GENESIS_VAPID_PUBLIC_KEY')).filter(Boolean);
  facts.vapid = target.vapidPublicKey ? allText.includes(target.vapidPublicKey) : vapidValues.length > 0;
  if (options.expectVapid === true && !facts.vapid) problems.push('falta la clave pública VAPID');
  if (options.expectVapid === false && facts.vapid) problems.push('clave pública VAPID inesperada');

  return { ok: problems.length === 0, problems, facts };
}

// Enlaces de assets en index.html y en los módulos JS (imports estáticos y dinámicos con nombre con hash).
export function assetReferences(text) {
  const refs = new Set();
  for (const m of text.matchAll(/(?:src|href)="\/?(assets\/[\w.-]+\.(?:js|css))"/g)) refs.add(m[1]);
  for (const m of text.matchAll(/["'`(/](?:\.\/|\/)?((?:assets\/)?[\w-]+-[\w-]{8}\.(?:js|css))["'`)]/g)) {
    refs.add(m[1].startsWith('assets/') ? m[1] : `assets/${m[1]}`);
  }
  return [...refs];
}

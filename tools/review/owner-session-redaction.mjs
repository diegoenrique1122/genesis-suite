// Redacción usada por owner-session-observer: sin dependencias, para poder probarla de forma unitaria.
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function redact(text, max = 220) {
  return String(text ?? '')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '<jwt>')
    .replace(/sb_(publishable|secret)_[A-Za-z0-9_-]+/g, '<clave>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<correo>')
    .replace(UUID, '<id>')
    .replace(/\b\d{6,}\b/g, '<num>')
    .slice(0, max);
}

// Ruta sin consulta; los parámetros solo se conservan si su valor es un identificador de pestaña corto.
export function redactUrl(raw) {
  try {
    const url = new URL(raw);
    const keep = [...url.searchParams].filter(([key, value]) => /^(tab|view|lang)$/.test(key) && /^[a-z_-]{1,24}$/i.test(value))
      .map(([key, value]) => `${key}=${value}`);
    return { host: url.host, path: redact(url.pathname, 160) + (keep.length ? `?${keep.join('&')}` : '') };
  } catch {
    return { host: '?', path: '<url no válida>' };
  }
}

export function supabaseWrite(method, raw) {
  const { path } = redactUrl(raw);
  const rpc = path.match(/^\/rest\/v1\/rpc\/([A-Za-z0-9_]+)/);
  if (rpc) return `${method} rpc ${rpc[1]}`;
  const table = path.match(/^\/rest\/v1\/([A-Za-z0-9_]+)/);
  if (table) return `${method} tabla ${table[1]}`;
  if (path.startsWith('/auth/v1/')) return `${method} auth ${path.replace('/auth/v1/', '')}`;
  if (path.startsWith('/storage/v1/')) return `${method} storage ${path.split('/').slice(3, 5).join('/')}`;
  if (path.startsWith('/functions/v1/')) return `${method} función ${path.split('/')[3]}`;
  return `${method} ${path}`;
}

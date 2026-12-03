-- GENESIS OS · Transición a Cloudflare: bloqueo REVERSIBLE de la interfaz antigua de Netlify en la API de datos.
--
-- Por qué: la interfaz publicada en https://genesis-os-pro.netlify.app (commit 2eb55d3) no es compatible con F1–F4 (por
-- ejemplo, F3.1 retira el guardado antiguo de Disciplina y F4 deja de alimentar la capacidad heredada). Netlify no puede
-- publicar otra versión (créditos agotados), así que la protección vive en el servidor: toda petición a PostgREST (tablas y
-- RPC, lectura o escritura) cuyo origen sea el sitio de Netlify, una rama o un despliegue suyo, se rechaza con 503 y un
-- mensaje de traslado. No afecta a Auth, Storage, Realtime ni a funciones Edge (llaman sin cabecera Origin), ni a la
-- interfaz nueva en Cloudflare, ni a herramientas de servidor sin Origin.
--
-- Mecanismo documentado de PostgREST/Supabase: `pgrst.db_pre_request` en el rol authenticator. La función vive en un esquema
-- propio (genesis_transition) para no alterar el catálogo de public/private (huellas de publicación intactas).
-- Reversión exacta: tools/release/transition/legacy-origin-gate.revert.sql.
-- Idempotente: se puede aplicar dos veces. No modifica datos.

begin;

create schema if not exists genesis_transition;
comment on schema genesis_transition is
  'Transición a Cloudflare (dic 2026): bloqueo reversible de la interfaz antigua de Netlify. Retirar con legacy-origin-gate.revert.sql.';
revoke all on schema genesis_transition from public;
grant usage on schema genesis_transition to anon, authenticated, service_role;

create or replace function genesis_transition.block_legacy_origin()
returns void
language plpgsql
stable
set search_path = ''
as $gate$
declare
  v_origin text := lower(coalesce(pg_catalog.current_setting('request.headers', true)::json ->> 'origin', ''));
begin
  -- Sitio, ramas y despliegues de Netlify: genesis-os-pro.netlify.app y <algo>--genesis-os-pro.netlify.app.
  if v_origin ~ '^https?://([a-z0-9-]+--)?genesis-os-pro\.netlify\.app$' then
    raise sqlstate 'PGRST' using
      message = pg_catalog.json_build_object(
        'code', 'GENESIS_MOVED',
        'message', 'Génesis OS se ha trasladado a https://genesis-os.diegoenrique1122.workers.dev · Genesis OS has moved to https://genesis-os.diegoenrique1122.workers.dev',
        'hint', 'https://genesis-os.diegoenrique1122.workers.dev',
        'details', null)::text,
      detail = pg_catalog.json_build_object('status', 503, 'headers', pg_catalog.json_build_object('Retry-After', '3600'))::text;
  end if;
end;
$gate$;

revoke all on function genesis_transition.block_legacy_origin() from public;
grant execute on function genesis_transition.block_legacy_origin() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'genesis_transition.block_legacy_origin';

commit;

-- PostgREST recarga su configuración (y la del rol) sin reinicio.
notify pgrst, 'reload config';
notify pgrst, 'reload schema';

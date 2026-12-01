-- GENESIS F0 · cierre común (lo añade scripts/lab/f0-sql.mjs al final de cada suite).
-- Devuelve los resultados en una excepción intencional: la transacción completa se revierte y no queda ningún dato.
do $f0_emit$
declare
  v_payload text;
begin
  select translate(encode(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by r.seq), '[]'::jsonb)::text, 'UTF8'), 'base64'), E'\n', '')
    into v_payload
  from f0_results r;
  raise exception 'F0_RESULTS_BEGIN%F0_RESULTS_END', v_payload;
end
$f0_emit$;

import "@supabase/functions-js/edge-runtime.d.ts";

import { withSupabase } from "@supabase/server";

import {
  parseRetentionRequest,
  RETENTION_BUCKET,
  RetentionError,
  runRetention,
} from "./retention.js";

/**
 * GENESIS OS — F6.1 · genesis-meal-evidence-retention
 *
 * Función interna (servicio a servicio, clave secreta; nunca desde el navegador) que aplica la retención de las fotos de
 * comida: DRY_RUN por defecto; EXECUTE solo si la política activa lo permite (desactivado en F6); EXECUTE_SYNTHETIC solo
 * borra objetos de cuentas @example.test. Lotes de 1 a 50, idempotente, borra con la API de Storage y deja que el
 * servidor archive solo lo que ya no existe. Sin cron: ningún trabajo programado la invoca en F6.
 *
 * Respuesta: recuentos y códigos; nunca rutas, claves ni datos de atletas.
 */
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

export default {
  fetch: withSupabase(
    {
      auth: "secret",
    },
    async (req, ctx) => {
      if (req.method !== "POST") {
        return json({ ok: false, code: "METHOD_NOT_ALLOWED" }, 405, { Allow: "POST" });
      }
      let request;
      try {
        const text = await req.text();
        if (text.length > 1024) throw new RetentionError("RETENTION_REQUEST_INVALID");
        request = parseRetentionRequest(text ? JSON.parse(text) : {});
      } catch {
        return json({ ok: false, code: "RETENTION_REQUEST_INVALID" }, 400);
      }
      const admin = ctx.supabaseAdmin as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
        storage: { from: (bucket: string) => { remove: (paths: string[]) => Promise<{ data: unknown; error: unknown }> } };
      };
      try {
        const result = await runRetention(
          {
            rpc: (name: string, args: Record<string, unknown>) => admin.rpc(name, args),
            removeObjects: (paths: string[]) =>
              admin.storage.from(RETENTION_BUCKET).remove(paths) as Promise<{ data: Array<{ name: string }> | null; error: unknown }>,
          },
          request,
        );
        return json(result);
      } catch (error) {
        if (error instanceof RetentionError) {
          return json({ ok: false, code: error.code }, error.status);
        }
        return json({ ok: false, code: "RETENTION_FAILED" }, 500);
      }
    },
  ),
};

import "@supabase/functions-js/edge-runtime.d.ts";

import { withSupabase } from "@supabase/server";

import { parseProcessorRequest, ProcessorError, runProgramDrafts } from "./processor.js";

/**
 * GENESIS OS — F7.6 · genesis-program-drafts
 *
 * Función interna (servicio a servicio, clave secreta; nunca desde el navegador) que prepara los borradores automáticos de
 * nutrición y entrenamiento de la cola private.program_draft_tasks. La llama private.genesis_dispatch_program_drafts() desde
 * pg_cron cuando hay trabajo y el procesamiento está activado. Una tarea cada vez, con arriendo; presupuesto de 25 s por
 * llamada. Solo prepara borradores: nunca aprueba, activa, envía correos ni avisos, ni borra.
 *
 * Respuesta: recuentos y códigos; nunca datos de atletas, claves ni rutas.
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
        if (text.length > 256) throw new ProcessorError("PROGRAM_DRAFTS_REQUEST_INVALID");
        request = parseProcessorRequest(text ? JSON.parse(text) : {});
      } catch {
        return json({ ok: false, code: "PROGRAM_DRAFTS_REQUEST_INVALID" }, 400);
      }
      const admin = ctx.supabaseAdmin as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
      };
      try {
        const result = await runProgramDrafts(
          { rpc: (name: string, args: Record<string, unknown>) => admin.rpc(name, args) as Promise<{ data: unknown; error: unknown }> },
          { limit: request.limit },
        );
        return json(result);
      } catch (error) {
        if (error instanceof ProcessorError) {
          return json({ ok: false, code: error.code }, error.status);
        }
        return json({ ok: false, code: "PROGRAM_DRAFTS_FAILED" }, 500);
      }
    },
  ),
};

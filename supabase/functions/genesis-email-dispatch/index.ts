import "@supabase/functions-js/edge-runtime.d.ts";

import { withSupabase } from "@supabase/server";

import {
  dispatchConfig,
  dispatchTransports,
  parseDispatchRequest,
  ProcessorError,
  runEmailDispatch,
} from "./processor.js";

/**
 * GENESIS OS — F8 (diciembre) · genesis-email-dispatch
 *
 * Función interna (servicio a servicio, clave secreta; nunca desde el navegador) que entrega los correos de la cola privada
 * private.email_outbox. La llama private.genesis_email_tick() desde pg_cron solo con el procesamiento activado, sin pausa
 * global y con trabajo listo. Arriendo por ronda, presupuesto de 25 s por llamada.
 *
 * SIMULACIÓN por defecto: sin la guarda del entorno (lista de proyectos fijada en el código, hoy vacía) ningún correo sale a la
 * red aunque EMAIL_DELIVERY_MODE=live y haya clave. Respuesta: recuentos y códigos; nunca direcciones, contenido, tokens ni
 * claves.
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
        if (text.length > 256) throw new ProcessorError("EMAIL_DISPATCH_REQUEST_INVALID");
        request = parseDispatchRequest(text ? JSON.parse(text) : {});
      } catch {
        return json({ ok: false, code: "EMAIL_DISPATCH_REQUEST_INVALID" }, 400);
      }
      const env = Deno.env.toObject();
      let config;
      let transports;
      try {
        config = dispatchConfig(env);
        transports = dispatchTransports(config, env, fetch);
      } catch (error) {
        const code = error instanceof ProcessorError ? error.code : "EMAIL_DISPATCH_NOT_CONFIGURED";
        return json({ ok: false, code }, 503);
      }
      const admin = ctx.supabaseAdmin as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
      };
      try {
        const result = await runEmailDispatch(
          {
            rpc: (name: string, args: Record<string, unknown>) =>
              admin.rpc(name, args) as Promise<{ data: unknown; error: unknown }>,
            transports,
          },
          config,
          { limit: request.limit },
        );
        return json(result);
      } catch (error) {
        if (error instanceof ProcessorError) {
          return json({ ok: false, code: error.code }, error.status);
        }
        return json({ ok: false, code: "EMAIL_DISPATCH_FAILED" }, 500);
      }
    },
  ),
};

import "@supabase/functions-js/edge-runtime.d.ts";

import { withSupabase } from "@supabase/server";

import { handleWebhook } from "./handler.js";

/**
 * GENESIS OS — F8 (diciembre) · genesis-email-webhook
 *
 * Recibe eventos de entrega del proveedor (aceptado, entregado, rebote, queja). Sin sesión (verify_jwt = false, withSupabase
 * auth "none", sin CORS: no la llama ningún navegador): la autorización es la firma Svix verificada sobre el cuerpo original
 * con EMAIL_WEBHOOK_SECRET. Sin ese secreto responde 503 y no procesa nada. Deduplica por id de evento en el servidor antes de
 * tocar estados. Nunca registra cuerpos, firmas ni direcciones.
 */
const MAX_DECLARED_BYTES = 65536;

export default {
  fetch: withSupabase(
    {
      auth: "none",
      cors: "disabled",
    },
    async (req, ctx) => {
      let bodyText: string | null = "";
      if (req.method === "POST") {
        const declared = Number(req.headers.get("content-length") ?? "0");
        bodyText = !Number.isFinite(declared) || declared > MAX_DECLARED_BYTES ? null : await req.text();
      }
      const admin = ctx.supabaseAdmin as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
      };
      let result;
      try {
        result = await handleWebhook(
          { method: req.method, headers: req.headers, bodyText },
          {
            env: Deno.env.toObject(),
            rpc: (name: string, args: Record<string, unknown>) =>
              admin.rpc(name, args) as Promise<{ data: unknown; error: unknown }>,
          },
        );
      } catch {
        result = { status: 500, body: { ok: false, code: "EVENT_NOT_RECORDED" } };
      }
      return Response.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
    },
  ),
};

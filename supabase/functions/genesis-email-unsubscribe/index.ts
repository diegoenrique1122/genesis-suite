import "@supabase/functions-js/edge-runtime.d.ts";

import { withSupabase } from "@supabase/server";

import { handleUnsubscribe, MAX_BODY_BYTES } from "./handler.js";

/**
 * GENESIS OS — F8 (diciembre) · genesis-email-unsubscribe
 *
 * Pública y SIN sesión a propósito (verify_jwt = false, withSupabase auth "none"): la llaman los clientes de correo (baja de
 * un clic, RFC 8058) y la página /correo/baja de la aplicación. La autorización es el token opaco de baja (HMAC de 256 bits,
 * guardado solo como hash, de un solo destinatario, propósito y remitente; caduca y se revoca al cambiar el correo).
 * GET no cambia nada. Nunca registra tokens ni cuerpos y nunca redirige.
 */
const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export default {
  fetch: withSupabase(
    {
      auth: "none",
    },
    async (req, ctx) => {
      let bodyText: string | null = "";
      if (req.method === "POST") {
        const declared = Number(req.headers.get("content-length") ?? "0");
        if (!Number.isFinite(declared) || declared > MAX_BODY_BYTES) {
          bodyText = null;
        } else {
          const raw = await req.text();
          bodyText = new TextEncoder().encode(raw).length > MAX_BODY_BYTES ? null : raw;
        }
      }
      const admin = ctx.supabaseAdmin as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
      };
      let result;
      try {
        result = await handleUnsubscribe(
          { method: req.method, url: req.url, contentType: req.headers.get("content-type"), bodyText },
          { rpc: (name: string, args: Record<string, unknown>) => admin.rpc(name, args) as Promise<{ data: unknown; error: unknown }> },
        );
      } catch {
        result = { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }, body: "Genesis · Servicio no disponible. / Service unavailable.\n" };
      }
      return new Response(result.body, { status: result.status, headers: { ...SECURITY_HEADERS, ...result.headers } });
    },
  ),
};

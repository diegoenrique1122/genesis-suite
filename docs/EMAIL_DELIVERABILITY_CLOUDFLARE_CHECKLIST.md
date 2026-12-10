# Checklist de entregabilidad del correo (F8 de diciembre) · antes del primer envío real

**Estado: NO EJECUTAR TODAVÍA.** F8 se entrega solo en simulación. Esta lista prepara la ventana del primer envío real a un
buzón autorizado, que tendrá su propia aprobación y comprobación. Durante el encargo F8:
- no se contrató ni configuró ningún proveedor;
- no se tocó DNS;
- ningún proyecto puede enviar.

## 0. Por qué hoy no sale nada (tres capas)

1. **Código:** `LIVE_ALLOWED_PROJECT_REFS = []` en `src/utils/emailTransport.js`, con la misma copia en
   `supabase/functions/_shared/genesis-engine/`. Aunque se configure `EMAIL_DELIVERY_MODE=live` y una clave, el modo sigue
   siendo `sandbox` y el transporte real no se crea (`PROJECT_NOT_AUTHORIZED` o `LOCAL_OR_UNKNOWN_PROJECT`).
2. **Base:** `email_settings_sandbox_only` (CHECK) solo admite `delivery_mode = 'sandbox'`, y cada fila registra
   `mode = 'sandbox'`.
3. **Operación:** el procesamiento nace apagado y hay pausa global en el Centro de mando.

Abrir cualquiera de las tres capas exige un cambio revisado en Git, migración y despliegue, nunca solo un secreto.

## 1. Dominio de envío

- [ ] Elegir un **subdominio dedicado** al envío (p. ej. `mail.<dominio>`), separado del dominio raíz y de los buzones
      personales.
- [ ] **Un `*.workers.dev` no sirve:** no es un dominio propio ni admite registros de verificación. La interfaz servida en
      Workers no sustituye la verificación del dominio de envío.
- [ ] Confirmar quién administra la zona DNS (Cloudflare) y que el cambio tendrá su propia ventana. Este encargo **no aplica
      cambios de DNS**.

## 2. Autenticación del dominio

| Registro | Qué comprobar |
|---|---|
| **SPF** | Un único registro TXT `v=spf1 … -all` (o `~all` durante la prueba) en el subdominio de envío, con el `include:` del proveedor. No duplicar SPF ni superar 10 consultas DNS |
| **DKIM** | Las claves (CNAME o TXT) que entregue el proveedor para ese subdominio, verificadas en su panel |
| **DMARC** | `_dmarc.<dominio>`: empezar en `p=none` con informes (`rua=`) a un buzón autorizado; subir a `quarantine` y luego a `reject` cuando los informes estén limpios |
| **Alineación** | El `From:` (`EMAIL_FROM_ADDRESS`) usa el dominio verificado; SPF o DKIM alineados con él |
| **Return-Path / MX de rebotes** | Si el proveedor lo pide, el registro de rebotes del subdominio |

- [ ] Comprobar los registros con una consulta DNS externa y en el panel del proveedor, antes de cualquier envío.

## 3. Cuota y límites

- [ ] Plan del proveedor (gratuito o de pago), cuota diaria y mensual y límite por segundo. Anotar el coste: en este lote el
      presupuesto es 0 $.
- [ ] Ajustar en el Centro de mando la cuota global diaria y mensual y la diaria por remitente **por debajo** de la del
      proveedor. Valores actuales: 100, 3000 y 100.
- [ ] Mantener la frecuencia por persona: 2 al día y 6 a la semana, sin contar los operativos.

## 4. Secretos (solo en el proyecto de Supabase autorizado; nunca en Git, en el navegador ni en los registros)

| Secreto | Uso |
|---|---|
| `EMAIL_PROVIDER_API_KEY` | Clave del proveedor (permiso mínimo: solo enviar) |
| `EMAIL_FROM_ADDRESS` | Remitente del dominio verificado |
| `EMAIL_WEBHOOK_SECRET` | `whsec_…` del webhook del proveedor (firma Svix verificada sobre el cuerpo original) |
| `EMAIL_DELIVERY_MODE` | `live` solo en la ventana. Sin las capas 1 y 2 abiertas no tiene efecto |
| `GENESIS_APP_ORIGIN` | Origen HTTPS de la aplicación servida. El de bucle local solo se admite en simulación |
| Vault `genesis_email_url` y `genesis_email_key` | Disparo del cron hacia `genesis-email-dispatch` |

- [ ] Registrar la URL del webhook en el proveedor: `https://<ref>.supabase.co/functions/v1/genesis-email-webhook`.
- [ ] Rotación: cambiar la clave del proveedor y el secreto del webhook si se exponen. El webhook responde 503 mientras falte
      el secreto.

## 5. Prueba controlada (ventana propia)

1. Proyecto y buzón **autorizados por Diego**, con un solo destinatario.
2. Cambio de código revisado: añadir el ref autorizado a `LIVE_ALLOWED_PROJECT_REFS` y la migración que admita `live`. Tests,
   CI y revisión.
3. Cuota global diaria a 1 o 2, una regla o campaña con un único destinatario y procesamiento activado bajo observación.
4. Comprobar:
   - una entrega con cabeceras `List-Unsubscribe` y `List-Unsubscribe-Post`;
   - SPF, DKIM y DMARC `pass` en las cabeceras recibidas;
   - el webhook «delivered» deduplicado;
   - la baja de un clic.
5. Apagar el procesamiento y documentar.

## 6. Cómo detener

- **Inmediato:** pausa global en el Centro de mando. El escaneo, el procesador y el cron dejan de actuar y lo pendiente
  espera.
- `node scripts/lab/f8-staging-install.mjs processing off --execute`, o `processing_enabled = false` en el proyecto
  autorizado.
- `cron.unschedule('genesis-email-every-minute')`.
- Retirar `EMAIL_DELIVERY_MODE` o la clave del proveedor (vuelve a simulación). Revertir el cambio de código de
  `LIVE_ALLOWED_PROJECT_REFS`.
- Rebotes y quejas reales: el webhook suprime la dirección (por hash) y lo siguiente se omite con su motivo.

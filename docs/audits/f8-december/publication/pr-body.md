Título: F8 de diciembre · Motor de correos y campañas, en sandbox y con los envíos desactivados

## Resumen

Publica el motor de correos y campañas de diciembre **solo en simulación y con el procesador apagado**. Nada de este PR envía
correos: no hay proveedor, ni dominio remitente, ni claves, y el código y la base solo admiten `sandbox`.

- **Campañas** en el Centro de mando para Coach Élite (a sus propios atletas con permiso) y Super Admin (solo a coaches con
  «Artículos y ofertas»). Evolución e Ignición no la tienen, ni en la interfaz ni en el servidor.
- **Permisos del atleta** para los correos de su coach, en Ajustes, y **página pública de baja** (`/correo/baja`).
- **Automatizaciones** (bienvenida, programa, insignias…), todas desactivadas al instalar.

Diego aceptó F8 visualmente en `94b277f`; `develop` = `f8-closed` = `1984612`. Desde entonces la rama añade solo herramientas de la
salida, arneses y documentos: ningún cambio en `src/`, `public/`, `supabase/` ni dependencias.

Informe: `docs/CLOSING_REPORT_F8.md`, apartado M. Evidencia: `docs/audits/f8-december/publication/`.

## Servidor: se aplica en producción ANTES de fusionar

| Orden | Versión | sha256 | Reversión |
|---|---|---|---|
| 1 | `20261210010000_genesis_f8_email_engine` | `8de5e838…` | `e439ef07…` |
| 2 | `20261210010100_genesis_f8_email_dispatch` | `dd2e5377…` | `5497de04…` |

- Historial 102 → 104. Crea 15 tablas en `private` y no cambia ninguna fila existente.
- Tres funciones Edge nuevas, con autorización propia: `genesis-email-dispatch`, `genesis-email-unsubscribe` y
  `genesis-email-webhook`. Las cinco que ya están en producción no se vuelven a desplegar.
- Única variable nueva: `GENESIS_APP_ORIGIN`, con el origen oficial.
- El cron `genesis-email-every-minute` queda instalado y, con F8 apagada, sale sin hacer nada. No se crean sus secretos de Vault.
- **No fusionar hasta que las dos versiones estén registradas y las tres funciones verificadas.**

## Pruebas

- `npm run verify` en la punta: lint, verificadores, 414 unitarias y compilación.
- Sobre una copia restaurada de producción:
  - ensayo 1 034/1 034; revertir devuelve el estado del respaldo y reaplicar da las mismas huellas;
  - procedimiento de producción 102 → 104, reversión a 102 y otra vez 104;
  - interfaz servida (`d6c3bbd`) y candidata con el servidor nuevo, 35/35: panel del coach, «Hoy» y borradores de F7.6;
  - extremo a extremo con el cron real, 18/18: pedir `live` queda bloqueado y no hay llamadas externas;
  - navegador, 120/120, y ciclo de migración con datos, 22/22.
- En revisión: suites F0–F8, aceptación alojada 22/22 y navegador 120/120.

## Cómo deshacerlo

- **Interfaz:** el Worker anterior en Cloudflare o revertir este merge. `d6c3bbd` funciona con el servidor de F8.
- **Servidor:** `tools/release/f8-release.mjs revert dispatch|all`. Conserva las preferencias y bajas, archiva las filas de F8 y
  no toca F7.6.

## Fuera de este PR

Proveedor, dominio remitente, DNS, webhook real, primer envío y encender el procesador. Tampoco cambian Trainer Pro V2, las
invitaciones, la purga de fotos, Supabase Auth ni las cuentas existentes.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

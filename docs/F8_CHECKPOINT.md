# F8 de diciembre · Motor de correos y campañas · Checkpoint (10 dic 2026, UTC)

## Dónde estamos

**F8 ACEPTADA E INTEGRADA · PUBLICACIÓN EN SANDBOX EN CURSO** (autorizada por Diego el 10 dic 2026, con el procesador apagado).
`develop` = `f8-closed` = `1984612`. La salida se prepara en `C:Usersdiegogenesis-f8-prod`, rama `release/fase-8-20261210`:
ensayo sobre la copia de producción superado. Pasos, pruebas y reversión: informe, M. Sin proveedor ni envíos reales.

| | |
|---|---|
| Worktree y rama | `C:\Users\diego\genesis-f8`, `feat/fase-8-email-lifecycle` desde `origin/main` = `d6c3bbd` |
| Commits locales | `29b5917` (F8.1 servidor), `9ea33f2` (F8.2 interfaz), `c27caad` (F8.3 herramientas), `07a937e` (F8.4 = candidata de código), `0d6fd82` (F8.5 lote), `adcf751` (F8.6 arnés de aceptación), `c7b0417` (F8.7 revisión visual), `94b277f` (F8.8 documentos), F8.9 (aceptación visual) |
| Revisión | `tmavvpogmyhecocmhrtz`: catálogo `f8`, historial 110. **No reinstalar.** Procesamiento de F8 apagado, 0 filas de F8, 0 cuentas `f0-*` |
| Secretos en revisión | Vault `genesis_email_url` y `genesis_email_key`, y `GENESIS_APP_ORIGIN` (persistentes). Ninguno temporal |
| Laboratorio | Docker `genesis-f8` en marcha, con F8 aplicada y el procesamiento apagado |

Informe: `docs/CLOSING_REPORT_F8.md` (resultado en revisión: K; revisión visual: G; aceptación: L). Evidencia: `docs/audits/f8-december/`.

## Resultados

| Prueba | Docker | Revisión |
|---|---|---|
| `npm run verify` | 414/414 unitarias y compilación | — |
| Ciclo de migración | 22/22 | ensayo revertido correcto |
| Suite F8 | 69/69 | 69/69 |
| E2E / aceptación alojada | 18/18 | 22/22 |
| Navegador | 120/120 | 120/120 |
| Escala con 149 atletas | 16/16 | — |
| Regresiones F0–F7.6 | en verde; F5 93/119 = línea base del laboratorio | en verde; F5 119/119 |
| Datos previos | — | 75/75 tablas sin cambios |

## Siguiente paso

La ventana de producción (informe, M.5): PR con CI verde → servidor 102 → 104 → funciones → merge → verificación. Si se interrumpe,
lee primero el estado con `apply-batch … status` y `f8-release … status`; no reapliques a ciegas.
El proveedor, el dominio y el primer envío real van en otro encargo (`docs/EMAIL_DELIVERABILITY_CLOUDFLARE_CHECKLIST.md`).

## Para repetir pruebas

```sh
# Revisión (en serie, con el procesamiento de F8 apagado)
node scripts/lab/f8-staging-install.mjs status
node tools/review/with-review-keys.mjs --with-secret scripts/lab/f8-review-acceptance.mjs
#   si se interrumpe: … f8-review-acceptance.mjs --cleanup <corrida>
GENESIS_LAB=genesis-f8 node tools/review/with-review-keys.mjs tools/review/f8-email-browser.mjs --target review
node tools/review/with-review-keys.mjs tools/review/f8-visual-review.mjs start     # cuentas QA + http://127.0.0.1:5334
node tools/review/with-review-keys.mjs tools/review/f8-visual-review.mjs cleanup   # al terminar

# Docker
GENESIS_LAB=genesis-f8 npm run lab:f0:up            # si el laboratorio no está en marcha (volcado de solo esquema de revisión)
GENESIS_LAB=genesis-f8 node scripts/lab/f8-migration-cycle.mjs
GENESIS_LAB=genesis-f8 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f8
# regresiones: añadir --with-migration tools/local-lab/f8/schema-only-seed.sql
F8_E2E_ENV_FILE=<fuera del repo> GENESIS_LAB=genesis-f8 node scripts/lab/f8-email-e2e.mjs --prepare   # y servir las funciones
GENESIS_LAB=genesis-f8 node tools/review/f8-email-browser.mjs
GENESIS_LAB=genesis-f8 node scripts/lab/f8-scale.mjs
```

## Pendiente de Diego

- Ver «Campañas» en producción con su sesión cuando termine la ventana, sin programar nada.
- Del encargo anterior (F7.6):
  - push de `b255328`;
  - limpieza de `genesis-compat-1063cd0`, `genesis-merge-f7`, `genesis-restore` y procesos 10812 / 2424;
  - aceptación visual de «Hoy».

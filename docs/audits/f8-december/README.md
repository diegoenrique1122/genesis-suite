# Evidencia · F8 de diciembre · Motor de correos y campañas

Candidata `07a937e`: servidor, funciones e interfaz de `c27caad`; F8.4 solo cambia el arnés del navegador. Solo datos sintéticos (cuentas `f0-*@example.test`). Sin direcciones reales, tokens, claves ni el secreto
del webhook: se comprobó con búsquedas de patrones antes de copiar.

## `lab/` · Docker `genesis-f8` (10 dic 2026, UTC)

| Archivo | Qué es |
|---|---|
| `migration-cycle.txt` / `.json` | Ciclo de migración 22/22: aplicar → probar → revertir con y sin datos → reaplicar, con las huellas base y aplicada |
| `suite-f8.txt` | Suite SQL de F8: 69/69 |
| `regressions-summary.txt` | Regresiones F0–F7.6 con F8 aplicada. F5 93/119, con la comparación sin F8 (mismos 26 identificadores) |
| `suite-f5.txt` / `suite-f5-without-f8.txt` | F5 con F8 y con F8 revertida en Docker |
| `email-e2e.txt` / `.json` | E2E real con pg_cron, Vault, http, Edge Runtime y RPC: 18/18 |
| `browser.txt` / `browser-checks.json` | Navegador 120/120 sobre `07a937e`: ES/EN × escritorio/móvil × claro/oscuro, accesibilidad, oclusión al final de la página (X.*) y «Hoy» sin llamadas de F8 |
| `screens/*.png` | Cinco capturas de la misma corrida: vista de plataforma, editor, revisión en móvil, permisos del atleta y página de baja. En las superficies más altas que la ventana, los elementos fijos ajenos (dock de mensajería) se ocultan solo durante la captura; la oclusión real la mide X.* (informe, hallazgo F.6) |
| `scale.txt` / `.json` | Escala con 149 atletas: 16/16 |

`npm run verify` (eslint, scripts, 414/414 unitarias y compilación) se ejecutó sobre los árboles de `c27caad` y `07a937e`. Lo
recogen los mensajes de los commits F8.3 y F8.4.

## `review/` · `genesis-f5-review` (`tmavvpogmyhecocmhrtz`), antes de la aprobación

| Archivo | Qué es |
|---|---|
| `pre-status.txt` | Estado de solo lectura: catálogo base, historial 108, sin F8 |
| `pre-rehearse.txt` | Ensayo completo en una transacción revertida: aplicar, registrar y revertir |
| `pre-apply-dry-run.txt` | Ensayo de aplicación revertido |

## `review/` · Instalación y aceptación, tras la aprobación de Diego (10 dic 2026, UTC)

| Archivo | Qué es |
|---|---|
| `install-01-status.txt` … `install-05-functions-secrets.txt` | Base e historial 108, instantánea y ensayo, aplicación y registro (110), comparación de datos (75 tablas sin cambios), funciones, secretos (solo nombres) y código desplegado = `07a937e` |
| `suites-summary.txt` | Suites F8 y F0–F7.6 en revisión, con la explicación del primer intento de F7.6 |
| `acceptance.txt` / `.json` | Aceptación alojada 22/22 (`f8r3fdeb6`) |
| `acceptance-run1.txt` | Primera corrida, 20/21: umbral de E.13 corregido en F8.6 |
| `browser.txt` / `browser-checks.json` / `screens/` | Navegador 120/120 (`df7846`) y dos capturas: Coach Élite y Super Admin |
| `function-logs.txt` | Recuentos de los registros de revisión: sin direcciones ni secretos; tokens solo en la URL de la pasarela |
| `visual-tool.txt` | Prueba de la herramienta de revisión visual y su limpieza |
| `final-state.txt` | Estado final y comparación con la instantánea previa |
| `accepted-state.txt` | El mismo estado, leído al registrar la aceptación visual de Diego (15:17 UTC) |

Búsqueda automática en estos archivos antes del commit: 0 tokens de baja, 0 enlaces con token, 0 claves o secretos, 0 direcciones
reales y 0 UUID. La huella de la fila de la clave de tokens se sustituyó por `<huella>`.

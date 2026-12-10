# Evidencia · Publicación de F8 en sandbox (10 dic 2026, UTC)

Informe: `docs/CLOSING_REPORT_F8.md`, apartado M. Sin direcciones reales, claves, tokens ni UUID: se buscó por patrones antes de copiar.
Los respaldos con datos reales están fuera del repositorio.

| Archivo | Qué es |
|---|---|
| `prod-preflight.json` | Producción antes de empezar, solo lectura: 16/16, historial 102 |
| `pr-body.md` | Texto del PR |

## `copy/` · copia restaurada de producción (`genesis-restore`)

| Archivo | Qué es |
|---|---|
| `rehearsal.txt` | Aplicar, suites (1 034/1 034), revertir y reaplicar |
| `rehearsal-run1-p23.txt` | Primera pasada, 1 033/1 034: P.23 de F6 cuenta el uso real de «Hoy»; falla igual sin F8 |
| `window-compat.json` | Interfaz servida `d6c3bbd` y candidata con el servidor de F8, y Campañas por plan: 35/35 |
| `email-e2e.json` | Extremo a extremo con el cron real: 18/18, `live` bloqueado |
| `browser.txt` | Campañas, permisos y baja en el navegador: 120/120 |
| `migration-cycle.txt` | Ciclo con y sin datos: 22/22 |
| `revert-with-rows.txt` | La herramienta de reversión con datos de F8 |

En los datos copiados hay dos imágenes con la dirección absoluta de producción (la marca de agua de la plataforma y el logo de un
coach). Los arneses las abortan y las cuentan aparte; cualquier otra petición a producción sería un fallo y no hubo ninguna.

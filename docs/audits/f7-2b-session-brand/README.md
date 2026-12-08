# Evidencia · F7.2b de diciembre (sesión, salida e Instagram de marca)

Salidas de los arneses, saneadas: rutas locales sustituidas por `<repo>`, sin claves, tokens ni correos reales. Las cuentas
son sintéticas (`f0-f72b…@example.test`) y se borraron al terminar cada corrida. Contexto en `docs/CLOSING_REPORT_F7_2B.md`.

## `lab/` · Docker `genesis-f7`

| Archivo | Qué es | Informe |
|---|---|---|
| `ui-e2e-all.{txt,json}` | E2E de F7.2b completo sobre la candidata limpia `da99956`: 101/101 | F.2 |
| `boot-base-9d29feb.json` | Primera medición de la base: los 5 indicadores y las lecturas por entrada | B.1, B.4 |
| `timing/boot-{base,cand}-{1,2,3}.json` | 3 corridas válidas por versión con la sonda en la página (`readyAt` y cascada de recursos) | B.5 |
| `timing/comparacion-base-candidata.txt` | Medianas por rol y cascada de peticiones de cada entrada | B.5 |
| `timing/*descartada*.txt`, `timing/summary.txt` | Corridas descartadas (2 por PGRST303 en la base, 1 por la sonda en la candidata) y registro completo | B.5 |
| `f71-regression-run1-ce3mv.{txt,json}` | Regresión de F7.1 en la cadena: 148/150 (AL.X y CE3.MV) | F.4, G.1 |
| `f71-regression-run2.{txt,json}` | F7.1 con CE3.MV corregido en su arnés: 149/150 (solo AL.X, del espejo) | F.4, G.1 |
| `f72-regression.{txt,json}` | Regresión de F7.2: 78/78 | F.4 |

## `review/` · `genesis-f5-review` (`tmavvpogmyhecocmhrtz`), desde localhost

| Archivo | Qué es | Informe |
|---|---|---|
| `acceptance-ui-e2e.{txt,json}` | Aceptación alojada de F7.2b sobre la candidata exacta: 101/101 | F.3 |
| `regressions-summary.txt` | Líneas de resultado de la cadena de regresiones (8 dic, 07:54–08:40 UTC) | F.4 |
| `f71-regression-run1-ce3mv.{txt,json}`, `f71-regression-run2.{txt,json}` | F7.1: 149/150 (CE3.MV) y 150/150 con el arnés corregido | F.4, G.1 |
| `f72-regression.{txt,json}`, `f6-ui-regression.txt` | F7.2 78/78 y F6 167/167 | F.4 |
| `hosted-e2e-f1-f5-onboarding.txt` | E2E alojados F5 40/40, F4 23/23, F3 24/24, F2 41/41, F1 32/32 y alta 27/27 | F.4 |
| `served-candidate.txt`, `served-ui-sweep.json` | Candidata servida (D10, D9, barrido, huecos de aceptación, estadísticas, tema, exportación) | F.4 |
| `served-ui-sweep-base-9d29feb.{txt,json}` | El mismo barrido sobre la base | F.4 |
| `state-before.txt`, `final-state.txt`, `final-state-2.txt` | Estado de revisión antes, al terminar la cadena y tras las repeticiones: f72, historial 105, 68 tablas y cron iguales, 19 cuentas QA previas | F.4 |

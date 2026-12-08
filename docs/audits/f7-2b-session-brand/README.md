# Evidencia · F7.2b de diciembre (sesión, salida e Instagram de marca)

Salidas de los arneses, saneadas: rutas locales sustituidas por `<repo>` y `<home>`, sin claves, tokens, contraseñas ni
correos reales. Las cuentas son sintéticas (`f0-f72b…@example.test` en los arneses y `qa-f72bv…@example.test` en la
aceptación visual) y se borraron al terminar cada corrida. Contexto en `docs/CLOSING_REPORT_F7_2B.md`.

## `lab/` · Docker `genesis-f7`

| Archivo | Qué es | Informe |
|---|---|---|
| `ui-e2e-all.{txt,json}` | E2E de F7.2b completo sobre la candidata limpia `da99956`: 101/101 | F.2 |
| `ui-e2e-all-6e8a7c1.{txt,json}` | El mismo E2E sobre la candidata aceptada `6e8a7c1`, con I.6L: 102/102 | K.3 |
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
| `acceptance-ui-e2e-6e8a7c1.{txt,json}` | La misma aceptación alojada sobre `6e8a7c1`, con I.6L: 102/102 | K.3 |
| `regressions-summary.txt` | Líneas de resultado de la cadena de regresiones (8 dic, 07:54–08:40 UTC) | F.4 |
| `f71-regression-run1-ce3mv.{txt,json}`, `f71-regression-run2.{txt,json}` | F7.1: 149/150 (CE3.MV) y 150/150 con el arnés corregido | F.4, G.1 |
| `f72-regression.{txt,json}`, `f6-ui-regression.txt` | F7.2 78/78 y F6 167/167 | F.4 |
| `hosted-e2e-f1-f5-onboarding.txt` | E2E alojados F5 40/40, F4 23/23, F3 24/24, F2 41/41, F1 32/32 y alta 27/27 | F.4 |
| `served-candidate.txt`, `served-ui-sweep.json` | Candidata servida (D10, D9, barrido, huecos de aceptación, estadísticas, tema, exportación) | F.4 |
| `served-ui-sweep-base-9d29feb.{txt,json}` | El mismo barrido sobre la base | F.4 |
| `state-before.txt`, `final-state.txt`, `final-state-2.txt` | Estado de revisión antes, al terminar la cadena y tras las repeticiones: f72, historial 105, 68 tablas y cron iguales, 19 cuentas QA previas | F.4 |

## `visual/` · Aceptación visual de Diego sobre `6e8a7c1` (8 dic 2026)

| Archivo | Qué es | Informe |
|---|---|---|
| `served-candidate.{txt,json}` | Compilación de revisión servida en `127.0.0.1:5297`: commit exacto, árbol limpio, destino revisión, sin el ref de producción, compuertas apagadas | K.1 |
| `qa-setup.txt` | Cuentas QA temporales preparadas y su comprobación (sin correos ni contraseñas) | K.1 |
| `preflight.txt` | Comprobación previa antes de entregar la candidata: 14/14 | K.1, K.3 |
| `clock-demo-selftest.txt` | Autocomprobación de la demostración del reloj: 7/7 | K.1, K.3 |
| `tarjeta-movil-antes-24e2355.png`, `tarjeta-movil-6e8a7c1.png` | Tarjeta de marca del atleta en móvil con un Instagram de 30 caracteres: cortado sin «…» y, tras F7.2b.4, con «…» | K.2 |
| `qa-cleanup.json`, `final-state.txt` | Limpieza de los datos QA del recorrido y comprobación independiente: instantánea idéntica, 0 cuentas y objetos QA, historial 105 | K.5 |

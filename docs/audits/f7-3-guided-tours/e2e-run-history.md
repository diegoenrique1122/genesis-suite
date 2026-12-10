# F7.3 · Historial de corridas del E2E de interfaz

Arnés: `tools/review/f73-guidance-browser.mjs`. Horas de inicio en UTC del 9 de diciembre de 2026 (campo `at` de cada informe).
Los informes de cada corrida están fuera de Git (`.lab/f73/ui/`, `.lab/f73/ui-review/`). Aquí se copian, saneados, los de
aceptación (`review/acceptance-ui-e2e*.*`, `lab/ui-e2e-all*.*`), la reproducción de D.12 (`review/d12-repro*`) y la
validación de D.17 (`review/d17-demo.*`, `lab/d17-demo.*`). Índice en el `README.md`.

- **Columna «Commit».** Es el `HEAD` de la corrida. «+ cambios» indica que la app (`src/`, `index.html`, `public/`,
  `package.json`, `vite.config.js`) tenía cambios sin commit: los de F7.3.1 antes de `69d6bdb`.
- **Arnés sin commit.** La marca de cambios del arnés no cubre `tools/`. Las corridas de 01:15, 01:22 y 02:45 en Docker
  llevaban ya el ajuste del arnés que después fue F7.3.3 (`f00d3cf`), F7.3.4 (`b96197c`) y F7.3.5 (`037569c`); la de 03:38,
  el de F7.3.6 (`3299f5b`); las de 03:48 a 04:04 en adelante, el de F7.3.7. `src/` no cambia desde `69d6bdb`.

| Hora | Entorno | Bloque | Commit | Resultado | Fallos | Causa | Corrección |
|---|---|---|---|---|---|---|---|
| 00:19 | Docker | barra lateral | `ff14cd2` + cambios | 23/25 | S.E1280d, S.M2 | S.E1280d: el espejo Docker responde 401 (PGRST303) al validar la sesión en el arranque y la app muestra «No pudimos validar tu cuenta» (entorno). S.M2: el foco se ponía por programa y `:focus-visible` no se pinta sin teclado | Arnés: ese diálogo se descarta solo en Docker y solo si hubo ese 401; S.M2 recorre con Tab y Mayús+Tab |
| 00:21 | Docker | recorridos | `ff14cd2` + cambios | 74/89 | T.*.2 (10, en los 8 perfiles), T.ai/av/aef/aem.6, X | El foco inicial caía en «Saltar», porque `showModal()` enfoca el primer control, y Enter saltaba el recorrido (X). Las RPC de carga del portal del atleta (POST) se contaban como escrituras del recorrido | App: el foco va a «Siguiente» (`GuidedTour.jsx`). Arnés: las escrituras se miden solo en las ventanas del recorrido |
| 00:28 | Docker | recorridos | `ff14cd2` + cambios | 91/91 | — | | |
| 00:30 | Docker | barra lateral | `ff14cd2` + cambios | 20/21 | X (espera de «Idioma: EN») | Tras pulsar ES/EN con el teclado, el foco caía al `body`: el botón usaba `disabled` mientras guardaba (previo a F7.3) | App: `aria-disabled` en `LocaleToggle.jsx` |
| 00:33 | Docker | barra lateral | `ff14cd2` + cambios | 24/24 | — | | |
| 00:34 | Docker | Modo Ejemplo | `ff14cd2` + cambios | 6/7 | X (espera de «Responder») | El arnés aplazaba la única tarjeta con chat, que luego faltaba para probar «Responder» | Arnés: aplaza una tarjeta sin «Responder» |
| 00:36 | Docker | Modo Ejemplo | `ff14cd2` + cambios | 10/12 | D.4, X | D.4: el roster se contaba antes de pintarse (0). X: tras recargar, el coach con atletas no tiene estado vacío, así que no hay CTA | Arnés: espera a «Ana Demo»; D.8 entra por Ayuda |
| 01:05 | Docker | Modo Ejemplo | `ff14cd2` + cambios | 21/21 | — | | |
| 01:05 | Docker | Ayuda | `ff14cd2` + cambios | 8/9 | H.3 | Foco puesto por programa, sin anillo visible | Arnés: llega con Tab |
| 01:06 | Docker | Ayuda | `ff14cd2` + cambios | 9/9 | — | | |
| 01:08 | Docker | todo | `69d6bdb` | 124/126 | T.ce.d.X, D.5 | T.ce.d.X: S.M1/S.M2 dejaban EN guardado en la cuenta QA del coach Élite y los recorridos esperaban ES. D.5: el canal del centro de avisos, montado antes de la demo, reintenta el socket en Docker, que no tiene tiempo real | Arnés (F7.3.2): restaura la preferencia de idioma; D.5 mide suscripciones y mensajes de datos del socket |
| 01:13 | Docker | todo | `37b6d36` | 113/114 | X | «Cannot access 'frames' before initialization»: una variable de D.5 tapaba el ayudante `frames` | Arnés (F7.3.3): la variable pasa a `rtSent` |
| 01:15 | Docker | Modo Ejemplo | `37b6d36` (arnés de F7.3.3) | 21/21 | — | | |
| 01:16 | Docker | todo | `f00d3cf` | **133/133** | — | | |
| 01:19 | Revisión | todo | `f00d3cf` | 20/21 | X (espera de «Language: ES») | En revisión, guardar el idioma tarda más. S.M2 volvía a pulsar con el teclado mientras el botón seguía `aria-disabled`; la pulsación de teclado no espera | Arnés (F7.3.4): `localeIdle` espera a que ningún botón ES/EN quede `aria-disabled` |
| 01:22 | Docker | barra lateral | `f00d3cf` (arnés de F7.3.4) | 24/24 | — | | |
| 01:22 | Revisión | todo | `b96197c` | **133/133** | — | Aceptación en revisión (`review/acceptance-ui-e2e.*`) | |
| 01:29 | Docker | todo | `b96197c` | **133/133** | — | Primer paso de la batería acumulada (`lab/ui-e2e-all-b96197c.*`) | |
| 02:45 | Docker | Modo Ejemplo | `b96197c` (arnés de F7.3.5) | 22/22 | — | Al cruzar criterios y comprobaciones: la salida de la demo desde Ayuda y la inactividad dentro de la demo no se ejercitaban | Arnés (F7.3.5): D.11 sale desde Ayuda; D.16 deja vencer la inactividad real con el reloj de Playwright |
| 02:47 | Docker | todo | `037569c` | **134/134** | — | Tramo final de la batería (`lab/ui-e2e-all.*`) | |
| 02:50 | Revisión | todo | `037569c` | 133/134 | D.5 | En la ventana de la demo entraron una lectura `GET /rest/v1/system_notifications` y un mensaje de transporte del socket. La ventana empezaba antes del clic, con la vista real montada: el centro de avisos lee al quedar suscrito su canal, y la suscripción coincidió con el clic (G.12) | Arnés (F7.3.6): la página registra cada `fetch` y cada envío por el socket con el estado de la demo; con la demo montada debe ser 0 |
| 03:38 | Docker | Modo Ejemplo | `037569c` (arnés de F7.3.6) | 22/22 | — | Validación de la atribución en la página | |
| 03:40 | Docker | todo | `3299f5b` | **134/134** | — | Aceptación final sobre F7.3.6 (`final2.sh`) | |
| 03:42 | Revisión | todo | `3299f5b` | 133/134 | D.12 | D.12 no decía qué parte fallaba (`review/acceptance-ui-e2e-3299f5b.*`) | Arnés: D.12 desglosado por partes (señales, rótulo, nombre, fila del CSV, red y socket) |
| 03:48 | Revisión | Modo Ejemplo | `3299f5b` (arnés con D.12 desglosado) | 22/22 | — | No se reprodujo | |
| 03:52 | Revisión | Modo Ejemplo | `3299f5b` (ídem) | 22/22 | — | Reproducción, repetición 1 (`review/d12-repro.txt`). La lectura del centro de avisos quedó «de la vista real antes de montarla» (G.12) | |
| 03:53 | Revisión | Modo Ejemplo | `3299f5b` (ídem) | 20/22 | D.5, D.12 | Repetición 2 (`review/d12-repro-2.json`). Con la demo montada, el socket envió el `phx_join` de `realtime:genesis-notifications:<usuario>` seguido de su `phx_leave`, sin ninguna llamada de datos. El centro de avisos se suscribió y se dio de baja antes de que abriera el socket; Phoenix guardó los dos mensajes y los envió al abrir (G.13) | Arnés (F7.3.7): esa pareja se clasifica como vaciado del búfer de la vista real; D.17 la reproduce reteniendo el socket |
| 03:55 | Revisión | Modo Ejemplo | `3299f5b` (ídem) | 22/22 | — | Repetición 3 | |
| 04:04 | Docker | Modo Ejemplo | `3299f5b` (arnés de F7.3.7) | 23/23 | — | D.17 en Docker: sin servicio de tiempo real, el socket no abre y no sale nada | |
| 04:05 | Revisión | Modo Ejemplo | `3299f5b` (arnés de F7.3.7) | 23/23 | — | D.17 en revisión (`review/d17-demo.*`): al liberar el socket salieron solo el `phx_join` y el `phx_leave` del centro de avisos (0 ms entre ambos). D.5 encontró además el vaciado sin retener nada y lo clasificó bien | |
| 04:07 | Docker | todo | `857ea6a` | **135/135** | — | Aceptación final (`lab/ui-e2e-all.*`) | |
| 04:09 | Revisión | todo | `857ea6a` | **135/135** | — | Aceptación final (`review/acceptance-ui-e2e.*`). D.5 y D.12 encontraron el vaciado del búfer y lo clasificaron; D.17 lo reprodujo (1 ms) | |

**Resultado.** La candidata `857ea6a` pasa 135/135 en Docker y 135/135 en revisión, con el árbol sin cambios en archivos con
seguimiento. Dos correcciones de la app salieron de estas corridas: el foco inicial del recorrido y el foco del selector ES/EN.
El resto fueron ajustes del arnés. Los fallos en revisión sobre `037569c` y `3299f5b` fueron de atribución de la ventana de
la demo, no de la demo: en los dos casos, con la demo montada no salió ninguna llamada de datos (informe, G.12 y G.13).

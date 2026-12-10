# F7.3 de diciembre · Checkpoint (Recorridos, Playbook y Modo Ejemplo)

> **Numeración.** «F7.3 diciembre = Recorridos, Playbook y Modo Ejemplo» pertenece al lote de diciembre, después de F7.1,
> F7.2 y F7.2b. La F7.3 histórica de Women's Performance conserva su número; su avance está en F6.

Última actualización: 9 de diciembre de 2026, F7.3.9 (aceptación de Diego).

## Estado

**CERRADA EN REVISIÓN · ACEPTADA POR DIEGO** (9 dic 2026, UTC) · integración local en `develop` con `f7-3-closed` (informe,
L) · sin push ni publicación. Candidata aceptada `857ea6a` (F7.3.7); F7.3.8 y F7.3.9 solo añaden documentos. Limpieza
comprobada: no quedaba ningún dato QA de F7.3 en revisión (informe, L.2).

Informe: `docs/CLOSING_REPORT_F7_3.md`. Evidencia saneada: `docs/audits/f7-3-guided-tours/`.

| Bloque | Qué | Estado |
|---|---|---|
| F7.3.0 | Mapa («F7.3 diciembre = Recorridos, Playbook y Modo Ejemplo») y continuidad | Hecho (ff14cd2) |
| F7.3.1 | Firma acoplada a la barra lateral, recorridos por perfil y plan, Modo Ejemplo, Ayuda y Playbook; unitarias 282/282; arnés E2E | Hecho (69d6bdb) |
| F7.3.2–F7.3.4 | Ajustes del arnés al encadenar bloques y en revisión (idioma guardado, tiempo real en Docker, variable `frames`, guardado del idioma antes del teclado) | Hecho (37b6d36, f00d3cf, b96197c) |
| F7.3.5 | Arnés: salida de la demo desde Ayuda (D.11), inactividad real durante la demo (D.16) y espera de la base en la escala de F7.1 | Hecho (037569c) |
| F7.3.6 | Arnés: atribución en la página de la prueba de red de la demo | Hecho (3299f5b) |
| F7.3.7 | Arnés: D.12 desglosado, vaciado del búfer del socket de la vista real y D.17 (socket retenido). Candidata probada | Hecho (857ea6a) |
| F7.3.8 | Aceptación final en Docker y revisión, batería acumulada F0–F7.2b, tamaño, informe, checkpoint, evidencia, mapa y continuidad | Hecho (90868f6) |
| F7.3.9 | Aceptación visual de Diego, limpieza de los datos QA comprobada y paso a `f7-3-closed` (informe, L) | Hecho (este commit) |

## Base y entornos (verificado el 8 dic 2026)

| | |
|---|---|
| `develop` | `6de61e4` = `f7-2b-closed` |
| `f7-2-closed` | `bbc5a6f` (etiqueta anotada, sin mover) |
| Rama | `feat/fase-7-3-guided-tours` desde `6de61e4`, sin upstream |
| Copia | `C:\Users\diego\genesis-f7-3`; CLI enlazado a `tmavvpogmyhecocmhrtz`; sin `.env*`; `supabase/.temp` y `.lab/` ignorados |
| Laboratorios | Docker `genesis-f7` (API 54541, espejo de revisión con F7.2); `genesis-f4`, `genesis-f5` y `genesis-f6` para la concurrencia de su fase |
| Revisión | `tmavvpogmyhecocmhrtz`: huella f72, historial 105; F7.3 no instala nada |
| Otras copias y stashes | Sin tocar; 2 stashes conservados |

## Cómo retomar

1. **Repetir la validación.** Siempre en serie, desde `C:\Users\diego\genesis-f7-3`:
   - `GENESIS_LAB=genesis-f7 node tools/review/f73-guidance-browser.mjs` → Docker; `--only sidebar|tours|demo|help` para un
     bloque;
   - `node tools/review/with-review-keys.mjs tools/review/f73-guidance-browser.mjs --target review` → revisión, con cuentas
     QA propias y limpieza;
   - batería acumulada: `.lab/f73/regressions/run-chain.sh` (fuera de Git; lista de pasos en el informe, F.4).
2. **Servir la candidata** (para volver a verla): `127.0.0.1:5297` con
   `node tools/review/with-review-keys.mjs tools/review/f71-served-candidate.mjs .lab/f73/visual/hold.mjs` (informe, J).
3. **Reversión de la interfaz:** `git revert --no-edit 857ea6a 3299f5b 037569c b96197c f00d3cf 37b6d36 69d6bdb`, en ese
   orden (informe, I). No hay datos, esquema ni banderas que deshacer.
4. **Integración local** (informe, L.3): fast-forward de `develop` hasta F7.3.9 en `C:\Users\diego\genesis-f1`, verify,
   `git diff --check 6de61e4..develop` y etiqueta anotada `f7-3-closed`. Push, publicación y F7.4 van en otros encargos.

## Contrato (resumen)

- **Barra lateral:** la firma va acoplada al pie de la barra del Command Center en escritorio (una sola firma; la flotante en
  el resto). La barra se contrae a un riel de 76 px, como preferencia del dispositivo. ES/EN conserva el foco de teclado.
- **Recorridos:** voluntarios (invitación discreta), 4–6 pasos por perfil y plan sobre controles `data-tour`, con contador,
  Anterior, Siguiente y Saltar. Escape = saltado. El foco vuelve al origen. Solo se guarda `{estado, versión}` por cuenta y
  perfil (`genesis.guide.tour.v1.<resumen>`). No navegan ni hacen nada por el usuario.
- **Modo Ejemplo:** cartera ficticia en memoria (Ignición 5, Evolución 9, Élite 10) con los mismos paneles y un cliente que
  solo responde a «Hoy», la métrica (descartada) y la analítica. Lo que llevaría a datos reales avisa «Acción deshabilitada en
  modo ejemplo». El CSV es de ejemplo. Salir restaura la vista real; recargar o cambiar de cuenta descarta la demo.
- **Ayuda:** botón con nombre accesible en el Command Center y en la cabecera del atleta. Repite el recorrido, entra y sale
  del Modo Ejemplo (coaches) y ofrece guías de tres pasos filtradas por rol, plan, apps y compuertas.

## Resultados (detalle en el informe)

- **Unitarias:** 282/282 (259 de la base y 23 de F7.3).
- **E2E de F7.3 sobre `857ea6a`:** 135/135 en Docker y 135/135 en revisión. K0 acredita el SHA, CLEAN no encuentra
  diferencias y PROD registra 0 peticiones a producción.
- **Prueba de red del Modo Ejemplo:** con la demo montada, 0 llamadas a rutas de datos y 0 suscripciones o mensajes de datos
  propios. La baja del canal del centro de avisos de la vista real (par `phx_join` + `phx_leave` del búfer del socket) se
  clasifica aparte; D.17 la reproduce de forma determinista (informe, G.12 y G.13).
- **Batería acumulada F0–F7.2b** (resuelve K.3 de F7.2b): ninguna regresión atribuible a F7.3.
  - *Base:* el catálogo de zonas horarias de D13 en las comprobaciones de residuos de F0, F2, F3 y F4, y la espera de la
    escala de F7.1, ya corregida (20/20).
  - *Laboratorio:* la función Edge que Docker no sirve (AL.X de F7.1; 150/150 en revisión) y las fotos locales de F1
    (32/32 tras copiarlas).
- **verify:** lint, 282/282 y compilación. `git diff --check` sin avisos. JS inicial +1 623 B (+0,21 %); total +60 530 B
  (+1,95 %).
- **Revisión:** f72, historial 105, instantánea sin cambios, 0 cuentas `f0-*` y las mismas 19 cuentas QA previas.

# F7.5 de diciembre · Checkpoint (reinicio de atletas y prueba del alta completa)

Última actualización: 9 de diciembre de 2026, F7.5.4 (cierre en revisión).

## Estado

**CERRADA EN REVISIÓN con el resultado real, pendiente de la revisión de Diego.**
- Sin integración en `develop`, sin etiqueta, sin push ni publicación.
- Producción no se leyó ni se tocó.
- Decisiones identificadas: D1 reinicio en producción, D2 publicación, D3 re-vincular al coach y D4 generación
  automática de rutinas (informe, K).

Informe: `docs/CLOSING_REPORT_F7_5.md`. Manual de la herramienta: `docs/F7_5_ATHLETE_RESET.md`. Evidencia saneada:
`docs/audits/f7-5-december/`.

| Bloque | Qué | Estado |
|---|---|---|
| F7.5.1 | Herramienta `tools/admin/athlete-reset.mjs` (inventario, respaldo, reinicio, comprobación y restauración), ensayo Docker 61/61 y 14 unitarias | Hecho (`73c2abd`) |
| — | Revisión: copia completa, inventario (10 atletas y 13 protegidas), un atleta (reinicio, restauración y reinicio) | Hecho, 17:52–18:03 UTC |
| F7.5.2 | Compuerta del alta pendiente: base 8/15 → candidata 15/15. **`src/` de la candidata** | Hecho (`e5af528`) |
| — | Revisión: lote de 9 (`f75-review-lote-1`) | Hecho, 18:13 UTC |
| — | Revisión: alta nueva y qué recibe el coach, 5 casos 57/57 (`8e492f`) | Hecho, 18:22–18:25 UTC |
| — | Revisión: limpieza de los casos, lote completo en el navegador 132/132 y cuentas protegidas 81/81 | Hecho, 18:35–18:49 UTC |
| F7.5.3 | Arnés de casos, fase de cuentas protegidas y señal del aviso «nuevo atleta» | Hecho (`0b7e8be`) |
| F7.5.4 | Informe, manual, checkpoint, evidencia, mapa y continuidad | Hecho (este commit) |
| — | Aceptación de Diego, integración local y `f7-5-closed` | Pendiente |

## Base y entornos (9 dic 2026)

| | |
|---|---|
| `develop` | `a535673` = `f7-4-closed` en `C:\Users\diego\genesis-f1` (sin cambios en F7.5) |
| Rama | `feat/fase-7-5-athlete-reset` desde `a535673`, sin upstream |
| Copia | `C:\Users\diego\genesis-f7-5`; CLI enlazado a `tmavvpogmyhecocmhrtz`; sin `.env*`; `.lab/` ignorado; `playwright-core` instalado con `--no-save` (sin cambios en `package.json`) |
| Laboratorio | Docker `genesis-f7` (espejo de revisión), limpio tras el ensayo |
| Revisión | `tmavvpogmyhecocmhrtz`: historial 106, `fn_hash 32e3e2e7…`. Los 10 atletas QA están en alta pendiente, sin datos de prueba ni sesiones; las 13 cuentas protegidas, idénticas y con sus 15 sesiones previas. Los residuos de las pruebas se limpiaron. Comprobado a las 18:49 UTC |
| Respaldos | `C:\Users\diego\genesis-backups\review-f75-*`, fuera de Git porque contienen datos de cuentas. La copia completa es `review-f75-20261209T1252` |
| Otras copias y stashes | Sin tocar; 2 stashes |

## Cómo retomar

1. **Volver a comprobar revisión**, en serie, desde `C:\Users\diego\genesis-f7-5`:
   - inventario de solo lectura: `node tools/review/with-review-keys.mjs tools/admin/athlete-reset.mjs inventory --target review --like "%" --out <dir>`;
     deben salir 10 atletas pendientes y la huella `e555026c`;
   - navegador:
     `node tools/review/with-review-keys.mjs tools/review/f75-onboarding-gate-browser.mjs --selection <dir>/selection.json --protected --label repaso`.
     Deja un borrador del alta por atleta, que hay que borrar después.
2. **Recuperar un atleta:** manual, §6.
3. **Si Diego acepta:** avance rápido de `develop` con `--ff-only`, `npm run verify`, `git diff --check a535673..develop` y
   la etiqueta local `f7-5-closed`. Push y publicación van aparte (D2).
4. **Producción:** solo con el lote D1 confirmado (proyecto, alcance, inventario de solo lectura autorizado y respaldo
   verificado), después de D2.

# F7.4 de diciembre · Checkpoint (Insignias personalizadas y cuestionario de selección)

> **Numeración.** «F7.4 de diciembre = Insignias personalizadas» pertenece al lote de diciembre, después de F7.1, F7.2,
> F7.2b y F7.3. La F7.4 histórica de Women's Performance («Integración, seguridad y pruebas por elegibilidad») conserva su
> número; su avance está en F6.

Última actualización: 9 de diciembre de 2026, F7.4.11 (informe y evidencia).

## Estado

**EN REVISIÓN.**
- **A:** espera la aprobación del lote de revisión (informe, G) para instalar su migración.
- **B:** aceptado en Docker y en revisión (fase B).
- Sin integrar en `develop`, sin `f7-4-closed`, sin push ni publicación.

Informe: `docs/CLOSING_REPORT_F7_4.md`. Evidencia saneada: `docs/audits/f7-4-december/` (`a-custom-badges/`,
`b-selection-questionnaire/`).

| Bloque | Qué | Estado |
|---|---|---|
| F7.4.0 | Mapa («F7.4 de diciembre = Insignias personalizadas»), decisión B de Diego y continuidad | Hecho (`379e657`) |
| F7.4.1 | Servidor de A: migración `20261209010000`, reversión, suite SQL 82/82, ciclo 19/19, concurrencia 16/16 | Hecho (`8e31b2b`) |
| F7.4.2 | Interfaz de A (vista «Insignias», gestor, «Otorgar», «Mis insignias», demo) y 24 unitarias | Hecho (`ccebb29`) |
| F7.4.3 | B: cuestionario de selección, 13 unitarias, paridad 48/48 y auxiliar de los arneses de regresión | Hecho (`5d2bce2`) |
| F7.4.4 | Accesibilidad de B: 89/89 | Hecho (`b3c036d`) |
| F7.4.5 | Accesibilidad y E2E de A (107/107), escala 30/30 y tamaño. **`src/` de la candidata** | Hecho (`a9075f8`) |
| F7.4.6 | Instalador del lote de revisión | Hecho (`d95272f`) |
| F7.4.7 | Modo revisión del arnés de A, recuento de funciones corregido (12), instantánea con nombre y navegación de F7.1 | Hecho (`e145cac`) |
| F7.4.8 | Arnés de F1 alojada: sección D adaptada al cuestionario | Hecho (`a9e5ff9`) |
| F7.4.9 | Arnés de idioma: expectativas al día (F5.3 y F6.2–F6.4) | Hecho (`c073345`) |
| F7.4.10 | Arnés de idioma: bucle de estados sin «Nuevo» (EVAL.2) | Hecho (`b631e37`) |
| F7.4.11 | Batería Docker y fase B en revisión, informe, checkpoint, evidencia, mapa y continuidad | Hecho (este commit) |
| — | Lote de revisión: instalar F7.4 y fase A | **Espera la aprobación de Diego** |

## Base y entornos (9 dic 2026)

| | |
|---|---|
| `develop` | `bbea90c` = `f7-3-closed` (sin mover) |
| Rama | `feat/fase-7-4-custom-badges` desde `bbea90c`, sin upstream |
| Copia | `C:\Users\diego\genesis-f7-4`; CLI enlazado a `tmavvpogmyhecocmhrtz`; sin `.env*`; `supabase/.temp` y `.lab/` ignorados |
| Laboratorios | Docker `genesis-f7` (espejo de revisión, F7.4 aplicada sin filas); `genesis-f4`, `genesis-f5` y `genesis-f6` para la concurrencia y F6 (carpetas `.lab/f{4,5,6}lab` creadas en esta copia, fuera de Git) |
| Revisión | `tmavvpogmyhecocmhrtz`: huella base (= f72), historial 105, 0 cuentas `f0-*`; **F7.4 NO instalada**. Comprobado a las 13:43 UTC: instantánea sin cambios frente a la previa a la fase B |
| Otras copias y stashes | Sin tocar (solo se copiaron, idénticas, las fotos locales de F1 desde la copia de F7.3); 2 stashes |

## Cómo retomar

1. **Si Diego aprueba el lote** (informe, G), en serie y desde `C:\Users\diego\genesis-f7-4`:
   - `node scripts/lab/f74-staging-install.mjs status`, después `snapshot save` y `rehearse`;
   - `node scripts/lab/f74-staging-install.mjs apply --execute`, después `register --execute`;
   - `node scripts/lab/f74-staging-install.mjs status` (debe decir f74 e historial 106) y `snapshot compare`;
   - `bash .lab/f74/battery/run-review.sh a` (fase A: suites SQL, E2E de A en revisión y regresiones);
   - comprobar 0 datos QA de F7.4 y actualizar el informe (E y M) y este checkpoint.
2. **Repetir la validación en Docker:** `bash .lab/f74/battery/run-docker.sh`. Para un solo arnés:
   - `GENESIS_LAB=genesis-f7 node tools/review/f74-badges-browser.mjs`;
   - `GENESIS_LAB=genesis-f7 node tools/review/f74-questionnaire-browser.mjs`;
   - `GENESIS_LAB=genesis-f7 node tools/review/f74-questionnaire-parity.mjs`;
   - `GENESIS_LAB=genesis-f7 node tools/review/f74-scale.mjs`.
3. **Revisión de B sin F7.4:** `bash .lab/f74/battery/run-review.sh b`.
4. **Servir la candidata:** `node tools/review/with-review-keys.mjs tools/review/f71-served-candidate.mjs
   .lab/f74/visual/hold.mjs` (informe, K). Para A, solo tiene sentido con F7.4 instalada.
5. **Reversión:**
   - migración en revisión, si se instaló: limpiar los datos QA de F7.4 y `revert --execute`;
   - interfaz: no integrar o `git revert` de F7.4.10 … F7.4.1 (informe, J).
6. **Integración local, push, publicación y F8:** en otros encargos.

## Contrato (resumen)

- **A · Insignias**
  - **Quién y a quién:** el Coach Élite crea hasta 24 plantillas activas (título, descripción, icono y acento de catálogos
    cerrados) y las entrega a sus atletas activos y asignados de cualquier plan (política B de Diego, 9 dic).
  - **Regla de entrega:** una por plantilla, atleta y día local del atleta. Lo recibido es una copia inmutable y solo
    «vista» cambia, una vez.
  - **Vitrina:** el atleta ve «Mis insignias» con «Nueva», la nota y el emisor (@usuario solo si es válido y el emisor sigue
    siendo Élite). Las de Génesis van aparte.
  - **Servidor:** una sola RPC (`genesis_coach_badges`) con verificación en cada llamada. Las tablas son privadas, sin
    acceso directo.
  - **Lo que no hace:** sin Storage, avisos, correos ni colas. «Hoy», el tablero y la analítica no llaman a insignias.
- **B · Cuestionario**
  - Tarjetas y opciones rápidas con «Otro» en el alta, la encuesta, «Completar datos», la reevaluación y el cambio de
    objetivo.
  - Mismas claves, validaciones, códigos y reglas del motor (paridad).
  - Nada viene marcado. «Ninguna» es explícita. «Sigue igual» / «Cambiar respuesta».
  - Resumen editable por bloques y el historial intacto.

## Resultados (detalle en el informe)

- **Unitarias:** 319/319 (282 de la base, 24 de A y 13 de B).
- **A:**
  - Docker: SQL 82/82, ciclo 19/19, concurrencia 16/16 y E2E 107/107.
  - Escala: 149 atletas, 30/30.
  - Revisión sin instalar: ensayo correcto y suites SQL 901/902 (CA.38, de base).
- **B:** paridad 48/48 y accesibilidad 89/89 en Docker. Fase B en revisión: F2 41/41, alta 27/27, continuidad 66/66, F1
  32/32, idioma 15/15 y candidata servida (encuesta, estadísticas y avisos 18/18, huecos de aceptación 38/38).
- **Regresiones F0–F7.3:** ninguna regresión de F7.4 en Docker ni en la fase B (informe, C). Fallos de base (CA.38 y el
  residuo del catálogo de zonas horarias) y de laboratorio (AL.X y las semillas de F5 y F6 que no tiene `genesis-f7`).
  Tres arneses se pusieron al día: F7.1 (F7.4.7), F1 (F7.4.8) e idioma (F7.4.9 y F7.4.10).
- **verify:** lint, 21 scripts, 319/319 y compilación. `git diff --check` sin avisos.
- **Tamaño:** JS inicial +3 533 B (+0,47 %); total +92 537 B (+2,92 %). Medido otra vez con el árbol limpio: idéntico.
- **Escala:** 30/30 en las cuatro corridas; las dos últimas, más lentas con la misma app (portátil con batería al 15 %;
  informe, D.1).

# F7.4 de diciembre · Checkpoint (Insignias personalizadas y cuestionario de selección)

> **Numeración.** «F7.4 de diciembre = Insignias personalizadas» pertenece al lote de diciembre, después de F7.1, F7.2,
> F7.2b y F7.3. La F7.4 histórica de Women's Performance («Integración, seguridad y pruebas por elegibilidad») conserva su
> número; su avance está en F6.

Última actualización: 9 de diciembre de 2026, F7.4.14 (aceptación visual de Diego).

## Estado

**CERRADA EN REVISIÓN · ACEPTADA POR DIEGO (9 dic 2026, UTC) · integración local en `develop` con `f7-4-closed` (informe,
M) · sin push ni publicación.**
- **A:** Diego aprobó el lote G el 9 dic, solo para revisión. La migración está instalada y registrada (historial 105 →
  106, huella f74 exacta, datos previos intactos). Permisos 48/48. La fase A encontró un defecto en «Otorgar insignia»,
  corregido en F7.4.12; después, E2E de insignias en revisión 109/109 (informe, A.6 y H.9).
- **B:** aceptado en Docker y en revisión (fases B y A).
- **Aceptación visual:** Diego dio el visto bueno a F7.4 sobre `a4ea8ef`. Los datos de su revisión visual se borraron y
  revisión volvió al estado previo (informe, M.1 y M.2).
- **Siguiente, en este encargo:** avance rápido de `develop` hasta F7.4.14, `npm run verify`, `git diff --check` y la
  etiqueta local `f7-4-closed` (informe, M.3). Push, publicación y F7.5 van aparte.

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
| F7.4.11 | Batería Docker y fase B en revisión, informe, checkpoint, evidencia, mapa y continuidad | Hecho (`fb918ed`) |
| — | Lote G aprobado por Diego (9 dic): instalar y registrar F7.4 en revisión, permisos y fase A | Hecho, 14:22–15:46 UTC (informe, A.6) |
| F7.4.12 | «Otorgar insignia» con la última lista del gestor (defecto de la fase A), unitaria y A.fresh. **`src/` de la candidata** | Hecho (`b4400af`) |
| F7.4.13 | Informe, checkpoint, evidencia, mapa y continuidad tras la instalación y la aceptación en revisión | Hecho (`a4ea8ef`) |
| — | Revisión visual de Diego (corrida `f74v99e6e4`) y limpieza de sus datos | Hecho, 16:23–16:32 UTC: **visto bueno de Diego** (informe, M) |
| F7.4.14 | Aceptación visual registrada; informe, checkpoint, evidencia, mapa y continuidad | Hecho (este commit) |
| — | Integración local: avance rápido de `develop`, verify, `git diff --check` y `f7-4-closed` | Tras este commit (informe, M.3) |

## Base y entornos (9 dic 2026)

| | |
|---|---|
| `develop` | `bbea90c` = `f7-3-closed` en la copia `C:\Users\diego\genesis-f1`, hasta el avance rápido a F7.4.14 (informe, M.3) |
| Rama | `feat/fase-7-4-custom-badges` desde `bbea90c`, sin upstream |
| Copia | `C:\Users\diego\genesis-f7-4`; CLI enlazado a `tmavvpogmyhecocmhrtz`; sin `.env*`; `supabase/.temp` y `.lab/` ignorados |
| Laboratorios | Docker `genesis-f7` (espejo de revisión, F7.4 aplicada sin filas); `genesis-f4`, `genesis-f5` y `genesis-f6` para la concurrencia y F6 (carpetas `.lab/f{4,5,6}lab` creadas en esta copia, fuera de Git) |
| Revisión | `tmavvpogmyhecocmhrtz`: **F7.4 instalada y registrada**, huella f74, historial 106 (última `20261209010000`), tablas de F7.4 vacías, 0 cuentas `f0-*` y las 19 cuentas QA de encargos anteriores. Comprobado a las 16:32 UTC, tras limpiar la revisión visual de Diego: instantánea sin cambios frente a «review-a» (tomada al empezar la fase A) |
| Otras copias y stashes | Sin tocar (solo se copiaron, idénticas, las fotos locales de F1 desde la copia de F7.3); 2 stashes |

## Cómo retomar

1. **Revisión visual** (hecha y aceptada; para repetirla, informe K), en serie y desde `C:\Users\diego\genesis-f7-4`:
   - `node tools/review/with-review-keys.mjs .lab/f74/visual/accounts.mjs prepare`. Las credenciales quedan en
     `.lab\f74\visual\credentials.local.txt`;
   - `node tools/review/with-review-keys.mjs tools/review/f71-served-candidate.mjs .lab/f74/visual/hold.mjs`, en otra
     terminal: `http://127.0.0.1:5297`;
   - al terminar, crear `.lab\f74\visual\STOP` y ejecutar `… accounts.mjs cleanup`.
   - Estado de revisión: `node scripts/lab/f74-staging-install.mjs status` y
     `node scripts/lab/f74-staging-install.mjs snapshot compare --as review-a`. Fuera de una corrida visual abierta, la
     comparación no debe encontrar cambios.
2. **Repetir la validación en Docker:** `bash .lab/f74/battery/run-docker.sh`. Para un solo arnés:
   - `GENESIS_LAB=genesis-f7 node tools/review/f74-badges-browser.mjs`;
   - `GENESIS_LAB=genesis-f7 node tools/review/f74-questionnaire-browser.mjs`;
   - `GENESIS_LAB=genesis-f7 node tools/review/f74-questionnaire-parity.mjs`;
   - `GENESIS_LAB=genesis-f7 node tools/review/f74-scale.mjs`.
3. **Repetir en revisión, con F7.4 instalada:** la fase A completa con `bash .lab/f74/battery/run-review.sh a`; el E2E de
   insignias, F7.2b y el tamaño con `bash .lab/f74/battery/run-fix.sh`.
4. **Reversión** (informe, J):
   - migración en revisión: cerrar antes cualquier corrida visual (`… accounts.mjs cleanup`); después,
     `node scripts/lab/f74-staging-install.mjs revert --execute`, que se niega si hay filas de F7.4;
   - interfaz: no integrar, o `git revert` de F7.4.12 … F7.4.1.
5. **Integración local** (en este encargo, tras F7.4.14; informe, M.3): en `C:\Users\diego\genesis-f1`,
   `git merge --ff-only feat/fase-7-4-custom-badges`, `npm run verify`, `git diff --check bbea90c..develop` y, si pasan,
   `git tag -a f7-4-closed`.
6. **Push, publicación y F7.5:** en otros encargos.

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

- **Unitarias:** 320/320 (282 de la base, 25 de A y 13 de B).
- **A:**
  - Docker: SQL 82/82, ciclo 19/19, concurrencia 16/16 y E2E 109/109 (con A.fresh, sobre el contenido de `b4400af`).
  - Escala: 149 atletas, 30/30.
  - Revisión sin instalar: ensayo correcto y suites SQL 901/902 (CA.38, de base).
  - Revisión con F7.4 instalada:
    - permisos 48/48;
    - suites SQL F0–F7 sin antepuesta 901/902 (CA.38, de base);
    - E2E de insignias 109/109 sobre `b4400af`, tras el defecto de H.9.
- **B:** paridad 48/48 y accesibilidad 89/89 en Docker. Fase B en revisión: F2 41/41, alta 27/27, continuidad 66/66, F1
  32/32, idioma 15/15 y candidata servida (encuesta, estadísticas y avisos 18/18, huecos de aceptación 38/38).
- **Regresiones F0–F7.3:** ninguna regresión de F7.4 en Docker, en la fase B ni en la fase A (informe, C).
  - Fallos de base: CA.38 y el residuo del catálogo de zonas horarias.
  - Fallos de laboratorio: AL.X y las semillas de F5 y F6 que no tiene `genesis-f7`.
  - En la fase A, F7.2b dio 101/102 por una medición inestable (H.10); repetida, 102/102.
  - Tres arneses se pusieron al día: F7.1 (F7.4.7), F1 (F7.4.8) e idioma (F7.4.9 y F7.4.10).
- **verify:** lint, 21 scripts, 320/320 y compilación sobre `b4400af`. `git diff --check` sin avisos.
- **Tamaño** (sobre `b4400af`): JS inicial +3 533 B (+0,47 %); total +92 869 B (+2,93 %).
- **Escala:** 30/30 en las cuatro corridas; las dos últimas, más lentas con la misma app (portátil con batería al 15 %;
  informe, D.1).

Título: Continuidad entre evaluación y propuesta (EVAL): «Actualizar evaluación», datos que faltan y EV-15 en el servidor

## Resumen

Corrección transversal posterior a F4. No es F5 y no cambia el cierre de F4.

- Un solo flujo para pedir información al atleta, «Actualizar evaluación», con un único siguiente paso visible y un solo canal abierto a la vez.
- La reevaluación valida y guarda solo los módulos solicitados (EV-15, también en el servidor). Ninguna petición termina ya en `22P02`.
- Contrato del cuestionario:
  - un cambio cosmético no pide nada;
  - una pregunta nueva necesaria pide solo lo que falta (`COMPLETE_MISSING`), sin tocar las respuestas, las revisiones ni el plan vigente.
- Cada revisión muestra su origen y la versión del cuestionario; el semáforo ya no vuelve a «Nuevo».
- Hay 13 correcciones de accesibilidad y el contraste del tema claro en los avisos del atleta está corregido (EV-17).
- Matriz de 429 controles en `docs/audits/controls-inventory-2026-12-04.{csv,md}`.

Informe completo: `docs/audits/evaluation-continuity-2026-12-04.md`.

## Servidor (ya publicado antes de fusionar este PR)

| Orden | Versión | sha256 | Reversión |
|---|---|---|---|
| 1 | `20261204230000_genesis_evaluation_continuity` | `6cba73bb…` | `377ab14e…` |
| 2 | `20261204234500_genesis_evaluation_answers_contract` | `ec847939…` | `74810fa0…` |

- Son migraciones nuevas: ninguna migración instalada se editó.
- No migran datos ni tocan Storage ni Auth.
- Se aplicaron en producción con `tools/release/apply-batch.mjs --batch eval` (historial 89 → 91), tras ensayarlas sobre un respaldo fresco de producción.
- La interfaz que sirve producción antes de este PR (`7d4a1c5`) sigue funcionando con el servidor nuevo.

## Pruebas

- `npm run verify` en la punta: lint, 20 verificadores, 166/166 unitarias y build.
- SQL:
  - EVAL 69/69 y EVAL.5 56/56 (sin las migraciones: 31/69 y 27/56);
  - ciclos aplicar/revertir/reaplicar 10/10 y 11/11;
  - concurrencia 13/13;
  - regresiones F0, F1, F2, F3, F4, D13 y push correctas en Docker y revisión.
- Ensayo sobre el respaldo fresco de producción: suites 527/527, sin cambios de datos, reversión al estado base con los datos del respaldo y reaplicación con huellas idénticas.
- Paquete servido en revisión (`d29a376`, mismo producto que la punta, que solo añade documentación):
  - EVAL 66/66, F2 42/42, F1 33/33 y F4 24/24;
  - encuesta, tema y marca PASS;
  - limpieza 0.

## Impacto

- Atletas y coaches existentes conservan respuestas, revisiones, propuestas, planes, objetivos, programas e historial.
- No hay envíos masivos: cada solicitud la hace individualmente el coach asignado.
- Trainer Pro V2 e invitaciones siguen apagados.

## Recuperación

- Interfaz: volver al despliegue anterior del Worker `genesis-os` o revertir el merge.
- Servidor, en orden inverso:
  1. `supabase/rollbacks/20261204234500_genesis_evaluation_answers_contract.revert.sql`, que devuelve la huella exacta de EVAL;
  2. si hace falta, `supabase/rollbacks/20261204230000_genesis_evaluation_continuity.revert.sql`.

  Después se retira cada versión del historial. Las filas creadas se conservan.

Fusionar con **merge commit**, sin squash ni rebase, y conservar la rama.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

# Ventana F6–F7.6 · interfaz servida (`1063cd0`, F5) con el servidor nuevo

Análisis estático del 9 dic 2026 (UTC) sobre `1063cd0` (lo que sirve el Worker `genesis-os`) y las siete migraciones del lote
(`tools/release/batch-f6-f76.mjs`). Cubre el intervalo entre la aplicación del servidor y el despliegue del merge, y el caso de
volver a la interfaz anterior sin revertir el servidor.

## RPC que llama la interfaz servida y cambian en el lote

| RPC | Cambio en el lote | Llamada de `1063cd0` | Resultado |
|---|---|---|---|
| `genesis_womens_performance_read` | F6.2: `create or replace`, misma firma `(uuid)`; devuelve más campos | `{ p_athlete }` | Compatible: la interfaz lee los campos que ya conocía |
| `genesis_womens_performance_reply` | F6.2: `create or replace`, misma firma `(uuid, uuid, text)` | `{ p_athlete, p_request, p_response }` | Compatible |
| `genesis_womens_performance_share` | F6.2: nueva firma `(text, boolean default false, uuid default null)`, devuelve `jsonb` | `{ p_focus, p_share_summary }` y `{ p_focus: null }` | Compatible: `p_focus` nulo retira el permiso; con tema, crea el permiso si falta y registra la solicitud. La interfaz ignora el valor devuelto |

El resto de funciones públicas del lote son nuevas: `genesis_meal_evidence_*`, `genesis_womens_performance_permission`,
`_withdraw`, `_clinical` y `_route`, `genesis_email_preferences`, `genesis_pilot_metric(s)`, `genesis_commercial_analytics`,
`genesis_coach_badges`, `genesis_program_drafts`, `genesis_program_draft_worker` y `genesis_report_time_zone`. La interfaz
servida no las llama.

## Cambios internos con efecto visible

- **«Hoy» (F7.6):** `private.genesis_triage_cards`, `_actions` y `_link` añaden la categoría `PROGRAM_DRAFT`.
  - Acciones `REVIEW`, `SNOOZE` y `DISMISS`, ya conocidas por la interfaz servida.
  - Enlace `/coach/client/<id>` con la pestaña `nutrition`, también conocida.
  - La interfaz servida no conoce la categoría: usa su rama por defecto (`src/utils/coachTriage.js`: «Aviso de la bandeja» /
    «Inbox notice»). La publicación de F5 probó esa misma rama con categorías desconocidas sobre la interfaz anterior
    (`bbcd99e`): aviso genérico con Revisar, Posponer y Descartar, y «Posponer» guardado en el servidor
    (`docs/audits/f5-trainerpro/publication/copy-old-ui-f5-compat.txt`, C.2–C.5).
  - Solo aparecen tarjetas cuando hay borradores nuevos tras la activación (sin relleno de la cartera).
- **Marca blanca (F6.3):** la guarda también protege `instagram_handle` para coaches no Élite. La interfaz servida recibe
  `GENESIS_WHITE_LABEL_ELITE_REQUIRED` si un coach no Élite lo intenta cambiar. Es la regla de F6.3, igual con la interfaz nueva.
- **Storage:** el lote no crea ni elimina políticas de `storage.objects`. F6.1 solo lee `storage.objects`.

## Conclusión

No se encontró ninguna llamada de `1063cd0` que falle con el servidor F6–F7.6. Durante la ventana, una tarjeta `PROGRAM_DRAFT`
se ve como aviso genérico y lleva a la ficha del atleta (Nutrición). La revisión del borrador llega con el merge.

Es un análisis estático: no se ejecutó la interfaz `1063cd0` contra la copia con el lote aplicado.

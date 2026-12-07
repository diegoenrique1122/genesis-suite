# F7.2 de diciembre · Contrato previo a implementación

Base local: `develop` y `f7-1-closed` en `43a8582`, con F7.1 y el diagnóstico de concurrencia. `npm run verify` pasó con 216 pruebas unitarias sobre esta base. La rama de F7.2 se creó desde la etiqueta. La instalación en revisión requiere la aprobación prevista en el encargo.

## Cobertura histórica pendiente

`athlete_programs` registra inicio, fin y estado del programa. La renovación puede cerrar un programa e insertar otro. El estado de una fila y su última actualización no bastan para reconstruir todas sus pausas y reactivaciones. Las operaciones administrativas actuales también actualizan perfiles y licencias. Falta identificar una fuente con cobertura verificable para la trayectoria histórica mensual de cada licencia.

El dato faltante afecta la retención real, las conversiones por etapa y el detalle de quién salió de una cohorte. Una fecha prevista de fin acredita una ventana contratada. La permanencia efectiva requiere evidencia durante la ventana evaluada.

## Contrato propuesto

- Anclar cada embudo a una población definida al entrar, con hitos fechados y una ventana de observación equivalente para el periodo de comparación. El rango «Todo» se muestra sin comparación cuando no haya una ventana anterior equivalente.
- Distinguir invitación registrada y alta completada. Para cartera histórica, fijar la atribución al coach en la fecha del hecho y comprobar la asignación vigente de nuevo antes de devolver cualquier detalle identificable.
- Separar el hito S10 y la renovación confirmada. Una renovación requiere evidencia del programa anterior y del nuevo, más una regla explícita sobre las interrupciones entre ambos.
- En cohortes, devolver cantidad elegible, cantidad observada y resultado por celda. Diferenciar ventana futura, evidencia insuficiente, ausencia de casos y cero medido. Si la evidencia es parcial, mostrar la cobertura antes de calcular o comparar una tasa. La mejor cohorte requiere un horizonte común y una cobertura suficiente.
- Usar los estados actuales para indicadores operativos actuales. Para el tramo pasado, usar hechos verificables y marcar lo demás como «sin evidencia histórica». Si se aprueba medir la permanencia completa hacia adelante, registrar transiciones fechadas de programas y licencias con un contrato de alcance separado.
- Mantener las RPC de analítica fuera de «Hoy». Probar autorización del agregado y del detalle por separado. Paginar el detalle y exportar cifras agregadas por defecto. Comparar alcance, latencia y memoria con la misma base de datos y carga.

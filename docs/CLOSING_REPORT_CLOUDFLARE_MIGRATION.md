# Migración a Cloudflare: publicación realizada, aceptación del usuario pendiente

Fecha: 3 de diciembre de 2026. La ventana fue autorizada expresamente por Diego. No se inicia F5.

Actualización de producto del 4 diciembre: PR #5 fusionado y desplegado, commit `375f10a`. Correcciones de interfaz
publicadas y verificadas: paquete 16/16, service worker 13/13, registro ES/EN 36 textos con mínimo 8,79:1 y escaneo
público con cero claves detectadas. D13 está instalada (historial 89). Informe vigente:
`docs/audits/post-cloudflare-closure-2026-12-04.md`, sección 8. Sigue pendiente revocar las claves en Google y completar
la aceptación autenticada y push de Diego. Las cifras de la ventana inicial se conservan como antecedentes.

## Publicación

- URL oficial: https://genesis-os.diegoenrique1122.workers.dev/
- URL de revisión: https://genesis-os-review.diegoenrique1122.workers.dev/
- PR #4: https://github.com/diegoenrique1122/genesis-suite/pull/4, fusionado con merge commit, sin squash ni rebase.
- Commit publicado: `92fa65d2ec7807bdcd09be4e78892417cb669746`.
- Árbol de la fusión idéntico al candidato ensayado `b753260`: `a9b0d6513ad2f0bcff0a0cc2764f4674148d7dfc`.
- CI del PR: ejecución `47177254835`, success. CI del merge: `47181269859`, success.
- Cloudflare build: `4a9576d8-02cf-4a23-a74f-889e85fa1b5b`, success.
- Worker version: `8f5ca253-d918-4094-bd6d-41f465565c48`.

## Servidor y datos

Supabase de producción: `kfcprkjhlcimdfcxputm`. Las nueve migraciones del lote se aplicaron en orden, con ensayo
transaccional previo, comprobación de catálogo y registro individual con guardas. Historial: 79 → 88.
Huella final: `204|82|40|51…`, idéntica a `after_all` del ensayo del mismo proyecto y candidato.

Antes de bloquear: respaldo `prod-E` con menos de una hora, seis archivos comprobados por SHA-256, 47 tablas sin deriva
y Storage 74/74 verificado por tamaño y SHA-256 local. La preparación y restauración del respaldo están documentadas
en `docs/audits/cloudflare-gate-b-production-2026-12-03.md` (433/433).

Tras instalar: 46 de las 47 tablas previas idénticas; la única diferencia es `private.nutrition_food_catalog` por la
columna de preparación. Una consulta de la huella de todas sus columnas originales confirmó que siguen idénticas.
Conserva sus 26 filas; 20 tienen estado de preparación informado. No se inventó información para las otras seis.
Las ocho tablas nuevas están vacías. Auth y Storage forman parte de las comparaciones de identidad/recuentos.

Respaldo posterior: `C:\Users\diego\genesis-backups\prod-cloudflare-post-20261203`, 55 tablas, 342 filas,
sin cambios durante el volcado. ACL heredada solo para el usuario y SYSTEM. No se crearon cuentas QA en producción.
Los respaldos contienen datos personales, permanecen fuera de Git y se conservan al menos 30 días desde la estabilidad
confirmada; todavía no se fija esa fecha de estabilidad ni se elimina nada.

## Comprobaciones publicadas

`verify:cloudflare:served --target production --commit 92fa65d2ec7807bdcd09be4e78892417cb669746`: **16/16**.
Identidad de versión, 53 archivos descargados sin faltantes, Supabase correcto, comprobación del paquete sin secretos,
VAPID pública presente, ambas banderas apagadas, cabeceras, service worker sin caché y rutas profundas correctas.
La pantalla pública de acceso se abrió en navegador y mostró el formulario de inicio de sesión.

`VITE_TRAINER_PRO_V2_WRITE=false` y `VITE_COACH_ATHLETE_INVITATIONS=false`; no se activó V2 ni invitaciones.
Supabase Auth confirmó el guardado del Site URL en el dominio oficial; Redirect URLs conserva el dominio oficial con `/`.
No se enviaron correos ni se probaron enlaces de recuperación de usuarios reales.

## Transición y recuperación

Bloqueo PostgREST de Netlify comprobado antes y después del lote: **8/8**; Cloudflare permanece permitido.
El bloqueo no cubre Auth, Storage, Edge ni Realtime: su compatibilidad fue aceptada con los caminos antiguos en revisión
(19/19, informe puerta A). No se afirma que el dominio antiguo esté completamente inhabilitado.
Netlify no fue eliminado ni recibió una página de aviso/redirección: no se verificó crédito disponible para publicarla
sin coste. El enlace nuevo debe compartirse con los usuarios. No se contrató ningún plan.

La reversión de hosting no restaura la base. No retirar el bloqueo ni reabrir la interfaz antigua incompatible sin
seguir el procedimiento de reversión de servidor ensayado. Conservar respaldos, ramas y etiquetas de recuperación.

## Incidencias de la ventana

- Dos errores 500/502 de la API de gestión interrumpieron consultas de catálogo. El instalador se detuvo; después de
  cada incidente se comprobó el estado mediante lecturas y se reanudó desde el siguiente paso. No se duplicaron versiones.
- La comprobación inmediatamente posterior al despliegue recibió algunos 404 y dio 10/16. Tras terminar el build se
  repitió y dio 16/16. No se cambió código ni se volvió a desplegar para resolverlo; no se atribuye una causa demostrada.

## Pendiente para el cierre de aceptación

Diego confirmó el 3 de diciembre de 2026: «perfecto luce bien». Se registra como aceptación visual de lo publicado.
No especificó el recorrido autenticado ni sus resultados por función; no se atribuyen pruebas de chat, exportación,
idioma, unidades ni entrega push a esa confirmación.

1. Diego entra con su propia cuenta de coach y comprueba Hoy, roster, ficha de atleta, chat, PDF/Excel, ES/EN y kg/lb,
   sin modificar datos reales. No se solicita ni utiliza la contraseña de ningún atleta.
2. Push: la clave pública está en el paquete, pero no hay prueba de entrega aceptada en el nuevo dominio. Los usuarios
   deben reactivar el permiso y suscripción allí; esa reactivación no equivale a una entrega verificada.
3. Safari y dispositivos físicos siguen sin aceptación. F5 permanece sin iniciar.

No declarar el piloto ni la aceptación autenticada completos a partir de las comprobaciones HTTP.

## Aceptación técnica posterior (QA, 3 de diciembre de 2026)

Informe completo, matriz de cobertura y defectos: `docs/audits/cloudflare-acceptance-2026-12-03.md`.

- **A. Commit publicado** (`92fa65d`; en revisión, `b753260` con el mismo árbol):
  - producción, solo en lectura: 16/16 paquete, 13/13 service worker, 8/8 bloqueo de Netlify, acceso público correcto y lote 9/9 con historial 88;
  - revisión: 262/262 en 17 arneses y 36/38 en el arnés de brechas (tope Ignición en la app servida, activaciones simultáneas por el último cupo, invitaciones, rutas, peticiones manipuladas, lb, chat);
  - barrido de 45 pantallas.
- **Defectos corregidos** en la rama `qa/cloudflare-acceptance-20261203`, solo frontend, **no publicados en producción**:
  - diálogo de activación con códigos y en español para coaches en inglés;
  - contraste 1,14:1;
  - 14 controles sin nombre accesible;
  - códigos de plan visibles.
- **B. Regresión** en revisión sobre los commits servidos `ab0de4c` y `691c892`: 262/262 en 17 arneses, brechas 38/38 y barrido sin controles sin nombre ni códigos en las pantallas de coach y atleta.
  Un fallo intermitente de la bandeja se debe a un timeout del servidor (57014) y queda como defecto D13 pendiente.
- **Pendiente de Diego:**
  - retirar de producción la función Edge `generate-athlete-analysis` (retirada del código en `2eb55d3`), que sigue ACTIVE con el secreto `GEMINI_API_KEY`;
  - el recorrido autenticado con su cuenta;
  - push en el dominio nuevo, Safari y dispositivos físicos;
  - aprobar la publicación de las correcciones.
- **Veredicto:** APTO CON LIMITACIONES para el hosting y el uso operativo. No es una aceptación clínica ni comercial, ni del piloto completo. F5 sigue sin iniciar.

## Bloque de cierre posterior (3–4 de diciembre de 2026)

Informe completo y matriz de cierre: `docs/audits/post-cloudflare-closure-2026-12-04.md`.

- **D2 (producción, hecho):**
  - función `generate-athlete-analysis` borrada (404 sin invocar al proveedor);
  - secreto `GEMINI_API_KEY` retirado y su ausencia comprobada por nombre;
  - las otras tres funciones y el cron de push, intactos.
  - Pendiente de Diego: revocar las claves en Google, la del servidor y la que sigue incrustada en el paquete antiguo de Netlify (D2b).
- **D13 (producción, hecho):**
  - la causa es `pg_timezone_names`, que recorre tzdata en cada enumeración;
  - migración `20261204031242_genesis_time_zone_catalog_d13` ensayada en Docker, revisión y la copia de un respaldo fresco de producción;
  - instalada y registrada (historial 89) con los datos de personas idénticos;
  - REQUEST_INFO con 149 atletas: 50,8 → 15,3 ms.
- **Interfaz D1, D3–D12:**
  - aceptada en revisión sobre `37b6d26`;
  - publicada mediante PR #5, commit `375f10a`; verificación posterior correcta (informe del 4 diciembre, sección 8).
- **Push:** inventariado; entrega y clic en el dominio de Cloudflare siguen sin probar (prueba manual de Diego).
- F5 sigue sin iniciar. El piloto no se declara aceptado.

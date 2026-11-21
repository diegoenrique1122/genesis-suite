# F4.3 / F4.4 — Compuerta de compilación de la escritura v2 de Trainer Pro

Fecha: 21 nov 2026 (UTC). Rama `integration/f5-2-a25`, sobre `373c219`. Cierra en local la brecha de despliegue del checkpoint (`GENESIS_F4_3_F4_4_CHECKPOINT_INTEGRACION.md` §4.1). **No se cambiaron migraciones, permisos ni Netlify; no hay push, despliegue ni SQL remoto.** Todo se validó en `genesis-a25` con cuentas ficticias.

## 1. Qué es y cómo se activa
- Variable de compilación **`VITE_TRAINER_PRO_V2_WRITE`**, leída en `src/utils/trainerProFlags.js` (mismo mecanismo que `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` y `VITE_GENESIS_VAPID_PUBLIC_KEY`: Vite la sustituye **al compilar**; no se lee en ejecución y nunca va en Git).
- **Apagada por defecto.** Solo el valor `true` (sin distinguir mayúsculas ni espacios) la enciende; ausente, vacía, `false`, `0`, `1`, `yes`, etc. dejan el modo v1.
- **Activar:** definir `VITE_TRAINER_PRO_V2_WRITE=true` en el entorno de compilación del destino (en Netlify, la variable del contexto correspondiente) y **volver a compilar y publicar**. **Desactivar:** quitarla o ponerla en `false` y volver a compilar y publicar. No hay cambio en caliente: es una propiedad del paquete. Esta tarea no tocó Netlify; la variable no existe en `.env.local` ni en el repositorio.
- **Requisito para encenderla:** la base de datos del destino debe tener P-A, P-B y D4 aplicadas, con el hash de D4 (`a2a537bbf8`, checkpoint §3). Apagarla no exige nada de la base de datos (v1 lo acepta cualquier versión: original, P-A, P-B y D4).
- Compilación requerida: una compilación normal (`npm run build` / `vite build`) con la variable definida o no. Las pruebas compilan tres paquetes (variable ausente, `false` y `true`) fuera del repositorio (`.lab/a25/dist/…`, ignorado por Git) con la URL y la clave pública del laboratorio y los sirven con `vite preview`.

## 2. Qué cambia en cada modo (solo la escritura; los lectores no dependen de la compuerta)
| | Compuerta apagada o ausente (v1) | Compuerta encendida (v2) |
|---|---|---|
| Formato que guarda | `schema_version: 1` (sin estado por serie) | `schema_version: 2` |
| Opciones del checklist | solo captura de peso, reps y RIR por serie | además «Omitir» por serie, «Omitir series restantes», «Hice otro ejercicio» y la columna «Estado» |
| Resumen del día | «N con datos · M sin registrar» | «N completadas · M omitidas · K sin registrar» |
| Finalizar sin series | recorrido anterior: sin confirmación, se guarda `{}` | pide confirmación explícita y guarda `exercises: []` |
| Si el servidor rechaza | aviso con el mensaje del servidor | aviso con el mensaje del servidor |
| **Reintento en v1** | no existe | **no existe**: una sola llamada a la RPC; si la rechaza, el atleta recibe el aviso y no se guarda nada (perdería el significado de omisiones y sustituciones) |
| Compatibilidad de la base de datos | cualquiera (original, P-A, P-B, D4) | P-A + P-B + D4 |
Los lectores del informe del coach y de la progresión leen v1, v2 y sustituciones **en ambos modos** (no se modificaron en esta entrega).

## 3. Evidencia por modo [P] (paquete compilado, `npm run lab:a25:flagbrowser`, 26/26; la función se restaura idéntica al terminar)
| Modo y destino | Resultado |
|---|---|
| **Variable ausente contra P-A** (A1–A6) | no se ofrecen omisiones, «omitir series restantes» ni sustituciones, ni la columna «Estado»; el resumen solo habla de lo que v1 guarda; se guarda en v1 contra P-A (BD: `schema_version` 1, sin `status`, cero conservado, series sin dato ausentes); finalizar sin detalle guarda `{}` sin confirmación |
| **`false` contra P-A** (A7–A8) | mismas opciones ausentes y guardado v1 correcto |
| **`true` contra D4** (B0–B5) | aparecen omitir (7 series), omitir series restantes (3) y sustituciones (3); se guarda en v2 con omisión y sustitución (prescrito `Remo con Barra`, ejecutado `Remo con Mancuerna`); la referencia de progreso del original sigue en 50 KG y no incorpora los 40 KG del sustituto |
| **`true` contra P-A** (C1–C3) | el servidor rechaza v2 y la pantalla avisa «no es compatible»; **una sola llamada** a la RPC (sin reintento en v1); **0 filas** y el total de sesiones sin cambios |
| **Volver a ausente contra D4** (D1–D6) | no se ofrecen opciones nuevas; la sustitución ya guardada **queda fuera de la progresión del original** (50 KG, no 40) y el ejercicio no sustituido (Press 60 KG) sigue contando; el guardado v1 se acepta contra D4 (formatos conviven); el coach, con el paquete en modo v1, ve las 6 sesiones, la sustitución con el ejercicio ejecutado y sus datos, la omisión como «Omitida» y las v1 con «Formato anterior» |
Otras comprobaciones: `scripts/verify-trainer-pro-flag.mjs` (parte de `npm test`: solo `true` enciende; una sola llamada de guardado en la pantalla y una sola llamada a la RPC en el servicio, sin bucles ni reescritura del formato; el constructor en modo v1 no emite estado ni sustituciones); los suites de navegador de la escritura v2 (`pbbrowser` 29, `d4browser` 27) arrancan el servidor de desarrollo con la compuerta encendida (`startApp(env, { v2Write: true })`, el valor por defecto del arnés), y `f43browser` 24 y `profileroute` 18 siguen en PASS.

## 4. Orden de publicación y de reversión (actualiza el checkpoint §4–§5)
**Publicación**
1. Aplicar P-A → P-B → D4 en la base de datos con los controles del checkpoint §3 y comprobar el hash de D4 (`a2a537bbf8`).
2. Publicar la aplicación **con la compuerta apagada** (variable ausente): trae los lectores, el informe del coach y la corrección de navegación, y sigue guardando en v1. Es seguro contra cualquier estado de la base de datos.
3. Con la base de datos verificada y la aceptación alojada mínima (checkpoint §7) hecha en una URL de prueba **con la compuerta encendida**, publicar la aplicación con la compuerta encendida.
**Reversión por etapas**
1. **Apagar la escritura nueva:** quitar la variable (o `false`) y volver a compilar y publicar. **Los lectores se conservan** (informe, progresión, corrección de navegación): ya no hace falta volver a un build anterior. Lo guardado en v2 y las sustituciones siguen legibles con ambos nombres y fuera de la progresión del original (D5 y D6 de la tabla anterior).
2. **Revertir la RPC si hace falta** (D4 → P-B → P-A) **solo después** de apagar la escritura: con la compuerta encendida y una RPC sin v2, el atleta recibe el aviso de versión no compatible y no puede registrar (C1–C3).
3. **No revertir los lectores** mientras existan sesiones con sustitución (el lector anterior a D4 las atribuye mal); condición y consulta de comprobación en el checkpoint §5.
**Dependencia con la coexistencia de F5:** ninguna; solo el orden de versiones de la CLI (checkpoint §6).

## 5. Límites y pendientes
- La compuerta es de **compilación**: cambiarla exige recompilar y publicar; no hay interruptor en caliente ni por usuario. Un interruptor en ejecución (p. ej. desde la base de datos) requeriría tabla o configuración nueva y queda fuera de alcance.
- Verificado en el paquete compilado del laboratorio; **falta** comprobarlo con el paquete real del destino alojado y con su variable de entorno (checkpoint §7, AH-1…AH-9) y definir cómo se configura la variable en el contexto de despliegue correspondiente (requiere autorización; no se tocó Netlify).
- En modo v1 no se ofrecen omisiones ni sustituciones: es lo que ese formato puede guardar; la experiencia de la pantalla en ese modo (resumen «con datos») puede ajustarse con producto.
- Siguen pendientes las decisiones de producto D2–D7 del checkpoint §9 y F5 en P3-base, trozo 2.

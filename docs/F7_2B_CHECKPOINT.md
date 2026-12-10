# F7.2b de diciembre · Checkpoint (Sesión, salida e Instagram de marca)

> **Numeración.** «F7.2b de diciembre» pertenece al lote de diciembre, después de F7.1 (Command Center) y F7.2 (Analítica
> comercial). La F7 histórica del mapa (Women's Performance, F7.1–F7.4) conserva su numeración; su avance está en F6.

Última actualización: 8 de diciembre de 2026, F7.2b.5 (aceptación visual de Diego y cierre para la integración local).

## Estado

**F7.2b · CERRADA EN REVISIÓN · ACEPTADA POR DIEGO (8 dic 2026, candidata `6e8a7c1`) · SIN PUSH NI PUBLICAR**

- **Candidata aceptada:** `6e8a7c1` (F7.2b.4). Sobre `da99956`, solo corrige el @usuario de la tarjeta de marca del atleta
  en móvil, que se cortaba sin «…» (informe, K.2).
- **Alcance:** interfaz, pruebas y documentación. Sin SQL, RLS, Edge Functions ni dependencias nuevas.
- **Docker `genesis-f7`:** E2E de F7.2b 101/101 sobre `da99956` y 102/102 sobre `6e8a7c1`.
- **Revisión** (`tmavvpogmyhecocmhrtz`), desde localhost: E2E de F7.2b 101/101 sobre `da99956` y 102/102 sobre `6e8a7c1`;
  regresiones acumuladas en verde; revisión intacta al terminar.
- **Revisión visual de Diego: aceptada** el 8 de diciembre de 2026 sobre `6e8a7c1`, servida en local contra revisión con
  cuentas QA temporales. Las cuentas y sus objetos se borraron y la limpieza se comprobó (informe, K.5).
- **Integración local:** este commit (F7.2b.5) es el cierre aceptado. `develop` avanza hasta él por fast-forward en
  `C:\Users\diego\genesis-f1`, y la etiqueta anotada `f7-2b-closed` se crea sobre él tras verify y `git diff --check` del
  rango (informe, L).
- **Fuera de este encargo:** push, PR, Worker, publicación y F7.3. Producción no se consultó.

Informe: `docs/CLOSING_REPORT_F7_2B.md`. Evidencia saneada: `docs/audits/f7-2b-session-brand/`.

| Bloque | Qué | Estado |
|---|---|---|
| F7.2b.0 | Continuidad y mapa (lote de diciembre) | Hecho (a07a595) |
| F7.2b.1 | Almacén de sesión, indicador único, inactividad, salida común e Instagram de marca; unitarias 259/259 | Hecho (10cacb4) |
| F7.2b.2 | Arnés E2E de interfaz (Docker y revisión) | Hecho (da99956) |
| F7.2b.3 | Aceptación alojada, regresiones, tiempos y barrido frente a la base, ajustes de arnés (sonda `readyAt`; CE3.MV de F7.1), informe, checkpoint y evidencia | Hecho (24e2355) |
| F7.2b.4 | @usuario recortado con «…» en la tarjeta de marca en móvil (hallazgo previo a la revisión visual); unitaria y E2E I.6L | Hecho (6e8a7c1) |
| F7.2b.5 | Aceptación visual de Diego, limpieza de los datos QA, evidencia, informe, checkpoint, mapa y continuidad | Hecho (este commit) |

## Base y entornos (verificado el 8 dic 2026)

| | |
|---|---|
| `develop` | `9d29feb` (F7.2 + corrección CE3.D del arnés de «Aplazar») |
| `f7-2-closed` | `bbc5a6f` (etiqueta anotada, sin mover) |
| Rama | `feat/fase-7-2b-session-brand` desde `9d29feb`, sin upstream |
| Copia | `C:\Users\diego\genesis-f7-2b`; CLI enlazado a `tmavvpogmyhecocmhrtz`; sin `.env*`; `supabase/.temp` y `.lab/` ignorados |
| Laboratorio | Docker `genesis-f7` (API 54541), espejo de revisión con F7.2 |
| Revisión | `tmavvpogmyhecocmhrtz`: huella f72, historial 105; F7.2b no instala nada |
| Otras copias y stashes | Sin tocar; 2 stashes conservados |

## Cómo retomar

1. **Repetir la validación.** Siempre en serie, desde `C:\Users\diego\genesis-f7-2b` y con `GENESIS_LAB=genesis-f7`:
   - `node tools/review/f72b-session-brand-browser.mjs` → Docker; `--only boot|session|signout|brand` para un bloque;
   - `node tools/review/with-review-keys.mjs tools/review/f72b-session-brand-browser.mjs --target review` → revisión, con
     cuentas QA propias y limpieza;
   - tiempos de entrada: `--only boot --label cand` aquí y, para la base, en `9d29feb` en modo detached con una copia del
     arnés sin seguimiento y `--label base` (informe, B.5);
   - regresiones acumuladas: informe, sección F.4.
2. **Aceptación visual:** hecha (informe, K). La preparación usó scripts de `.lab/f72b/visual/` fuera de Git: cuentas QA
   temporales con limpieza, candidata servida hasta un archivo de parada y demostración del reloj. Integración local:
   informe, L.
3. **Reversión de la interfaz:** informe, sección I (`git revert 10cacb4`; sin datos ni esquema que deshacer).
4. F7.3, F7.4 y F8 se encargan por separado.

## Contrato (resumen)

- **Sesión:** una sola suscripción a Auth (`src/session/sessionStore.js`) con generaciones. La identidad se lee una vez por
  generación y la comparten Login, la ruta protegida, el tema y el idioma. Reconfirmación y renovación no releen; cambio de
  cuenta, sesión nueva del mismo usuario y salida abren generación. Las respuestas de otra generación se descartan.
- **Indicador:** una capa de arranque con tareas registradas (Login, identidad, tema, ruta y cargas de pantalla completa).
  «Preparando Genesis OS…» en la entrada, «Cargando…» después y «Cerrando sesión…» al salir.
- **Inactividad** (salida gestionada por la app):
  - Super Admin: 20 min siempre;
  - Coach y Atleta: 30 min, o sin salida por inactividad con «Mantener conectado» (desmarcada por defecto);
  - aviso modal 60 s antes;
  - cuenta desde la última actividad humana; reanudar, renovar el token o una petición automática no reinician el plazo;
  - pestañas sincronizadas con BroadcastChannel y alternativa en `localStorage`: un mensaje de actividad cada 15 s como
    máximo, con seudónimo de sesión y sin tokens ni datos personales.
- **Salida:** `auth.admin.signOut(jwt, 'local')` y después `auth.signOut({ scope: 'local' })`. Una sola operación en vuelo.
  Conserva las sesiones de otros dispositivos. Bloquea la vista hasta confirmar; si el servidor falla, muestra el error y
  permite reintentar.
- **Instagram:** `coaches_profile.instagram_handle` con la guarda de F6. Normalización única (`src/utils/instagramHandle.js`),
  destino fijo `https://instagram.com/{usuario}`. Se muestra en Ajustes (solo Élite), en la tarjeta del portal del atleta y
  en el pie de los cuatro exportadores PDF, solo para la marca Élite del coach asignado. Cero peticiones añadidas.

## Resultados (detalle en el informe)

| Prueba | Resultado |
|---|---|
| `npm run verify` / `git diff --check` | Correcto (unitarias 259/259) / limpio |
| E2E de interfaz F7.2b, Docker | 101/101 sobre `da99956` (boot 11, session 18, signout 45, brand 23, más K0, SETUP, CLEAN y PROD); 102/102 sobre `6e8a7c1` (brand 24, con I.6L) |
| E2E de interfaz F7.2b, revisión | 101/101 sobre `da99956` y 102/102 sobre `6e8a7c1`, servidas en local (mismos controles) |
| Aceptación visual (`6e8a7c1`) | Comprobación previa 14/14; demostración del reloj 7/7; visto bueno de Diego el 8 dic; limpieza QA sin diferencias |
| Indicadores durante la entrada (base → candidata) | 5 → 1 en coach, atleta y Super Admin |
| Lecturas de perfil por entrada | 8 → 5 (coach y atleta), 8 → 6 (Super Admin); idioma 2 → 1; tema y plazas sin cambio |
| «Hoy» | 0 llamadas a Embudos y Cohortes; 0 fragmentos de la analítica |
| Tiempo hasta la pantalla lista (Docker, medianas de 3 corridas) | Coach 1 028 → 1 011 ms; atleta 811 → 712 ms; Super Admin 980 → 662 ms |
| Barrido de 36 pantallas contra revisión (base → candidata) | Peticiones 592 → 525; repetidas 56 → 46; `users_master` repetido en 14 → 0 pantallas; contraste, foco y consola iguales |
| Regresiones acumuladas | F7.1: Docker 149/150 (AL.X, del espejo) y revisión 150/150 con CE3.MV corregido en su arnés. F7.2 78/78 y 78/78. F6 167/167. F5 40/40, F4 23/23, F3 24/24, F2 41/41, F1 32/32, alta 27/27. Candidata servida: D10, D9 17/17, barrido, huecos 38/38, estadísticas 18/18, tema 18/18, exportación 18/18 |
| Estado de revisión al terminar | f72, historial 105, 0 cuentas `f0-*`; 68 tablas y cron iguales a la instantánea; 19 cuentas QA previas sin tocar |

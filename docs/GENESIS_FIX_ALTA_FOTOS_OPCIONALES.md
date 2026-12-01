# Corrección separada · Alta con fotos opcionales (bloqueo del piloto)

Rama: `fix/alta-fotos-opcionales` (desde `main` @ `2eb55d3`, independiente de F0) · Estado: **preparada y validada en ensayo; no aplicada en ningún proyecto**.

## Problema

La interfaz del alta presenta las fotos iniciales como opcionales (decisión del 27 de noviembre, `GENESIS_MASTER_ROADMAP_2026_11.md`, F1.2).
El servidor del proyecto de revisión vuelve a exigir las tres fotos: `complete_athlete_onboarding` responde `THREE_PHOTOS_REQUIRED`.
**Un atleta que omite las fotos no puede completar el alta. Es un bloqueo del alta para el piloto.**

Además, el aviso al coach llega con texto mal codificado: «Â¡Nuevo Atleta en Sala de Espera!» y «biometrÃ­a».

## Causa

`20261130120000_genesis_athlete_nominal_invitation.sql` (en el proyecto de revisión, versión `20261129025057`) redefine la función a partir de una versión anterior a `20261128043801_optional_onboarding_photos.sql`.

En el proyecto de revisión se aplicó después que la de fotos opcionales. En `main` también va detrás por orden de archivo. En ambos casos deshace la corrección anterior.

## Corrección

`supabase/migrations/20261130170000_genesis_onboarding_optional_photos_restore.sql` aplica un parche en sitio con las mismas anclas comprobadas de la migración original de fotos opcionales.

- **Qué conserva:** firma, permisos, comentario, invitación nominal, bloqueo de fila, activación única y la regla de venta de F0 si estuviera aplicada.
- **Qué sigue comprobando:** que cada foto aportada pertenece al atleta y existe en Storage.
- **Aviso al coach:** indica cuántas fotos se aportaron (0 a 3) y vuelve a ser legible.
- **Sin cambios de datos.** Si la función ya está corregida, no hace nada.
- **Reversión:** `supabase/rollbacks/20261130170000_genesis_onboarding_optional_photos_restore.revert.sql`. Restituye la definición previa exacta (hash idéntico comprobado).

## Evidencia

Prueba: `supabase/tests/onboarding/optional_photos_restore.sql`, con datos ficticios y transacción siempre revertida.

| Ensayo | Resultado |
|---|---|
| Docker `genesis-f0`, espejo de staging con F0 aplicada | 8/8 |
| Docker sin la corrección (la prueba detecta el fallo) | 1/8: solo pasa el alta con 3 fotos |
| `tmavvpogmyhecocmhrtz`, transacción revertida | 8/8. Después staging sigue igual (`THREE_PHOTOS_REQUIRED` presente) y hay 0 cuentas ficticias |
| Corrección y reversión en la misma transacción | Hash de la función idéntico al original |

Comando:

```
node tools/local-lab/onboarding/optional-photos-check.mjs --target local|staging
```

En local requiere el laboratorio `genesis-f0` (`npm run lab:f0:up` en la rama de F0). En staging requiere el CLI enlazado a `tmavvpogmyhecocmhrtz`.

## Publicación

Es independiente de F0, pero **debe estar en servidor antes del piloto**. No cambia la interfaz. Requiere aprobación explícita.

1. Proyecto de revisión: `apply_migration` en `tmavvpogmyhecocmhrtz` y repetir el ensayo, que debe dar 8/8.
2. Producción: comprobar primero, en solo lectura, si la función de producción tiene el mismo defecto. Después hacer el ensayo con transacción revertida y, solo con confirmación, aplicar.

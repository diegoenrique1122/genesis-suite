// F7.4 de diciembre · Iconos del catálogo cerrado de insignias (mismos códigos que el servidor: private.genesis_cb_params).
// Módulo aparte para que la medalla y el editor compartan el mapa sin romper el refresco rápido de Vite.
import {
  CalendarCheck, Dumbbell, Flame, HeartHandshake, Medal, Mountain, Shield, Sprout, Star, Sunrise, Target, Trophy,
} from 'lucide-react';

export const BADGE_ICON_COMPONENTS = Object.freeze({
  MEDAL: Medal,
  TROPHY: Trophy,
  STAR: Star,
  FLAME: Flame,
  CALENDAR_CHECK: CalendarCheck,
  TARGET: Target,
  DUMBBELL: Dumbbell,
  SHIELD: Shield,
  HEART_HANDSHAKE: HeartHandshake,
  MOUNTAIN: Mountain,
  SUNRISE: Sunrise,
  SPROUT: Sprout,
});

/** Contador de claves para montar diálogos nuevos (sustituye a Date.now(): puro y sin colisiones en el mismo milisegundo). */
let sequence = 0;
export function nextDialogKey() {
  sequence += 1;
  return sequence;
}

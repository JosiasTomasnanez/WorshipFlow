import { DEEDS, type Deed, type Pedal, pressName, savedPedals } from "./pedals";
import type { Program } from "./program";

interface Shortcut {
  keys: readonly string[];
  /** Cómo se escribe en la ayuda. */
  label: string;
  deed: Deed;
}

/**
 * Las primeras son las mismas que en Playback, para quien ya las sabe de memoria. Las últimas las
 * mandan los pedales de pasar páginas.
 */
export const SHORTCUTS: readonly Shortcut[] = [
  { keys: [" "], label: "Espacio", deed: "play" },
  { keys: ["ArrowRight"], label: "→", deed: "next" },
  { keys: ["ArrowLeft"], label: "←", deed: "previous" },
  { keys: ["l"], label: "L", deed: "again" },
  { keys: ["i"], label: "I", deed: "repeat" },
  { keys: ["f"], label: "F", deed: "band" },
  { keys: ["e"], label: "E", deed: "free" },
  { keys: ["Home"], label: "Inicio", deed: "rewind" },
  { keys: ["PageDown", "ArrowDown"], label: "Pedal derecho", deed: "advance" },
  { keys: ["PageUp", "ArrowUp"], label: "Pedal izquierdo", deed: "repeat" },
];

/** En un repertorio, también las mismas que en Playback. */
export const SONG_KEYS = [
  { label: "⇧ →", does: "La canción que sigue, ya" },
  { label: "⇧ ←", does: "La canción anterior" },
  { label: "1 a 9", does: "Esa canción de la lista" },
];

/** Las que se explican en la ayuda: primero las que eligieron, y sin las que cambiaron. */
export function listedKeys(pedals: readonly Pedal[] = savedPedals()) {
  const changed = new Set(pedals.map(({ press }) => press));
  return [
    ...pedals.map(({ press, deed }) => ({ label: pressName(press), does: DEEDS[deed].does })),
    ...SHORTCUTS.filter(({ keys }) => !keys.every((key) => changed.has(key))).map(
      ({ label, deed }) => ({ label, does: DEEDS[deed].does }),
    ),
  ];
}

type Around = Pick<Program, "next" | "previous">;

/** A cuál de la lista lleva una tecla. `null` si no hay ninguna ahí, y `undefined` si no es para eso. */
export function songFor(key: string, shift: boolean, { next, previous }: Around) {
  if (shift && key === "ArrowRight") return next;
  if (shift && key === "ArrowLeft") return previous;
  return /^[1-9]$/.test(key) ? Number(key) - 1 : undefined;
}

/**
 * La tecla que se apretó, si es para la app. Lo que ya usa el control que está elegido no se toca, ni
 * lo que es del navegador: con Ctrl+P se quiere imprimir, no ver los pads.
 */
export function keyFor(event: KeyboardEvent): string | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const inside = event.target instanceof Element ? event.target : null;
  if (inside?.closest("input, [role=slider]")) return null;
  if ((event.key === " " || event.key === "Enter") && inside?.closest("button, a, summary")) {
    return null;
  }
  return event.key.length === 1 ? event.key.toLowerCase() : event.key;
}

/** Lo que hace esa tecla cuando nadie le eligió otra cosa. */
export const usualDeed = (key: string): Deed | null =>
  SHORTCUTS.find((shortcut) => shortcut.keys.includes(key))?.deed ?? null;

export interface Call {
  /** La eligieron ustedes: va antes que cualquier otra cosa que hiciera esa tecla. */
  own: boolean;
  deed: Deed;
}

/** Qué pide una tecla, un pedal o un botón MIDI. */
export function callFor(press: string, pedals: readonly Pedal[] = savedPedals()): Call | null {
  const own = pedals.find((pedal) => pedal.press === press);
  if (own) return { own: true, deed: own.deed };
  const deed = usualDeed(press);
  return deed && { own: false, deed };
}

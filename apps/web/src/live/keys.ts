import type { SongHands } from "./hands";
import type { Program } from "./program";

interface Shortcut {
  keys: readonly string[];
  /** Cómo se escribe en la ayuda. */
  label: string;
  does: string;
  action: (stage: SongHands) => void;
}

/**
 * Las primeras son las mismas que en Playback, para quien ya las sabe de memoria. Las últimas las
 * mandan los pedales de pasar páginas.
 */
export const SHORTCUTS: readonly Shortcut[] = [
  {
    keys: [" "],
    label: "Espacio",
    does: "Tocar o pausar",
    action: (stage) => stage.playPause(),
  },
  {
    keys: ["ArrowRight"],
    label: "→",
    does: "La parte que sigue",
    action: (stage) => stage.step(1),
  },
  {
    keys: ["ArrowLeft"],
    label: "←",
    does: "La parte anterior",
    action: (stage) => stage.step(-1),
  },
  { keys: ["l"], label: "L", does: "Una vez más", action: (stage) => stage.again() },
  {
    keys: ["i"],
    label: "I",
    does: "Repetir, y dejar de repetir",
    action: (stage) => stage.toggleRepeat(),
  },
  {
    keys: ["f"],
    label: "F",
    does: "Bajar o subir la banda",
    action: (stage) => stage.toggleBand(),
  },
  {
    keys: ["e"],
    label: "E",
    does: "Espontáneo, y volver con la banda",
    action: (stage) => stage.toggleFree(),
  },
  {
    keys: ["Home"],
    label: "Inicio",
    does: "Volver al principio, con la música en pausa",
    action: (stage) => stage.rewind(),
  },
  {
    keys: ["PageDown", "ArrowDown"],
    label: "Pedal derecho",
    does: "Empezar, y después siguiente ya",
    action: (stage) => stage.advance(),
  },
  {
    keys: ["PageUp", "ArrowUp"],
    label: "Pedal izquierdo",
    does: "Repetir, y dejar de repetir",
    action: (stage) => stage.toggleRepeat(),
  },
];

/** En un repertorio, también las mismas que en Playback. */
export const SONG_KEYS = [
  { label: "⇧ →", does: "La canción que sigue, ya" },
  { label: "⇧ ←", does: "La canción anterior" },
  { label: "1 a 9", does: "Esa canción de la lista" },
];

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
  if (event.key === " " && inside?.closest("button, a, summary")) return null;
  return event.key.length === 1 ? event.key.toLowerCase() : event.key;
}

export const shortcutFor = (key: string): Shortcut | null =>
  SHORTCUTS.find((shortcut) => shortcut.keys.includes(key)) ?? null;

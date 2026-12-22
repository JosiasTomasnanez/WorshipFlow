import type { Stage } from "./stage";

interface Shortcut {
  keys: readonly string[];
  /** Cómo se escribe en la ayuda. */
  label: string;
  does: string;
  action: (stage: Stage) => void;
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
  { keys: ["i"], label: "I", does: "Repetir sin parar", action: (stage) => stage.toggleRepeat() },
  {
    keys: ["f"],
    label: "F",
    does: "Bajar o subir las pistas",
    action: (stage) => stage.toggleBand(),
  },
  {
    keys: ["Home"],
    label: "Inicio",
    does: "Volver al principio",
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
    does: "Repetir sin parar",
    action: (stage) => stage.toggleRepeat(),
  },
];

/** La acción de una tecla, si tiene. Lo que ya usa el control que está elegido no se toca. */
export function shortcutFor(event: KeyboardEvent): Shortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const inside = event.target instanceof Element ? event.target : null;
  if (inside?.closest("dialog, input, [role=slider]")) return null;
  if (event.key === " " && inside?.closest("button, a, summary")) return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  return SHORTCUTS.find((shortcut) => shortcut.keys.includes(key)) ?? null;
}

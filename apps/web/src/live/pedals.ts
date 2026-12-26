/** Qué hace cada pedal, tecla o botón MIDI, elegido por ustedes. Vale para este equipo: el pedal es de acá. */
import { recall, remember } from "../ui/memory";
import type { SongHands } from "./hands";

type Hands = (stage: SongHands) => void;

/** Lo que se puede pedir sin mirar la pantalla. El orden es el de la lista donde se elige. */
export const DEEDS = {
  advance: { does: "Empezar, y después siguiente ya", hands: (stage) => stage.advance() },
  play: { does: "Tocar o pausar", hands: (stage) => stage.playPause() },
  next: { does: "La parte que sigue", hands: (stage) => stage.step(1) },
  previous: { does: "La parte anterior", hands: (stage) => stage.step(-1) },
  again: { does: "Una vez más", hands: (stage) => stage.again() },
  repeat: { does: "Repetir, y dejar de repetir", hands: (stage) => stage.toggleRepeat() },
  band: { does: "Bajar o subir la banda", hands: (stage) => stage.toggleBand() },
  free: { does: "Espontáneo, y volver con la banda", hands: (stage) => stage.toggleFree() },
  pad: { does: "Solo pad", hands: (stage) => stage.padOnly() },
  rewind: {
    does: "Volver al principio, con la música en pausa",
    hands: (stage) => stage.rewind(),
  },
  finish: { does: "Terminar", hands: (stage) => stage.finish() },
  nextSong: { does: "La canción que sigue, ya", hands: null },
  previousSong: { does: "La canción anterior", hands: null },
  nothing: { does: "Nada", hands: null },
} as const satisfies Record<string, { does: string; hands: Hands | null }>;

export type Deed = keyof typeof DEEDS;

export interface Pedal {
  /** Lo que manda al apretarlo: una tecla, como `PageDown`, o algo MIDI, como `midi 1 note 36`. */
  press: string;
  deed: Deed;
}

const KEY = "pedales";
/** Más no hay en ninguna pedalera, y lo guardado puede ser cualquier cosa. */
const MOST = 60;

const isPedal = (one: unknown): one is Pedal => {
  const { press, deed } = (one ?? {}) as Partial<Pedal>;
  return typeof press === "string" && typeof deed === "string" && Object.hasOwn(DEEDS, deed);
};

export function savedPedals(): readonly Pedal[] {
  const found = recall(KEY);
  return Array.isArray(found) ? found.filter(isPedal).slice(0, MOST) : [];
}

export const savePedals = (pedals: readonly Pedal[]) =>
  remember(KEY, pedals.length > 0 ? pedals : null);

/** Le da otra cosa que hacer. Con `null` vuelve a lo de siempre. */
export function withPedal(pedals: readonly Pedal[], press: string, deed: Deed | null) {
  const changed = pedals.map((one) => (one.press === press && deed ? { press, deed } : one));
  if (deed === null) return changed.filter((one) => one.press !== press);
  return changed.some((one) => one.press === press) ? changed : [...changed, { press, deed }];
}

const NAMES: Record<string, string> = {
  " ": "Espacio",
  ArrowRight: "→",
  ArrowLeft: "←",
  ArrowUp: "↑",
  ArrowDown: "↓",
  PageDown: "Page Down",
  PageUp: "Page Up",
  Home: "Inicio",
  End: "Fin",
  Backspace: "Borrar",
  Delete: "Suprimir",
};
const NOTES = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];

/** Sin la octava: cada programa las numera a su manera, y lo que no cambia es el número. */
export const noteText = (note: number) => `${note} · ${NOTES[note % 12]}`;

/** Cómo se lo nombra en la pantalla. */
export function pressName(press: string): string {
  const [, kind, number] = /^midi \d+ (\w+) (\d+)$/.exec(press) ?? [];
  if (kind === "note") return `Nota ${NOTES[Number(number) % 12]} (${number})`;
  if (kind === "control") return `Control ${number}`;
  if (kind === "program") return `Programa ${Number(number) + 1}`;
  return NAMES[press] ?? (press.length === 1 ? press.toUpperCase() : press);
}

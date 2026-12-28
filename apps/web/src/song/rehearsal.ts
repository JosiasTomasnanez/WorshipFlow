/**
 * Ensayar en casa: qué toca cada uno, cómo quiere oírse y cuánto más lento va. Queda aparte de todo lo demás:
 * lo que se cambie ensayando no puede aparecer el día que se toca.
 */
import { recall, remember } from "../ui/memory";
import { HYMN } from "./demo";
import type { Manner } from "./manner";

/** Cómo se oye lo que toca uno. */
export type Share = "none" | "low" | "all" | "alone";

export interface Mine {
  /** Las familias de instrumentos que toca. */
  kinds: readonly string[];
  share: Share;
}

/** Cuánto más lento que como va. */
export const PACES = [1, 0.9, 0.8, 0.7] as const;
export type Pace = (typeof PACES)[number];

/** Una canción que se está ensayando más lento. */
export interface Slowed {
  song: string;
  pace: Pace;
  manner: Manner;
}

/** Más lento que esto las pistas ya no se pueden hacer: es el mínimo de `wf-stretch`. */
const LEAST = 0.6;
/** Cada una ocupa tanto como la canción: quedan las últimas que se ensayaron. */
const KEPT = 3;

/** La canción más lento, en el mismo tono. */
export function slower({ shift, speed }: Manner, pace: Pace): Manner {
  if (pace === 1) return { shift, speed };
  return { shift, speed: Math.max(LEAST, Math.round(speed * pace * 1e6) / 1e6) };
}

const KEY = "ensayo";
const SHARES: readonly unknown[] = ["none", "low", "all", "alone"];
const saved = () => (recall(KEY) ?? {}) as { kinds?: unknown; share?: unknown; slowed?: unknown };

/** Lo que toca es de la persona, y no de una canción: se elige una sola vez. */
export function savedMine(): Mine {
  const { kinds, share } = saved();
  return {
    kinds: Array.isArray(kinds) ? kinds.filter((kind) => typeof kind === "string") : [],
    share: SHARES.includes(share) ? (share as Share) : "none",
  };
}

export const saveMine = (mine: Mine) => remember(KEY, { ...saved(), ...mine });

/** Las que se ensayan más lento, desde la última. */
export function savedSlowed(): Slowed[] {
  const { slowed } = saved();
  return Array.isArray(slowed) ? slowed.filter(isSlowed) : [];
}

export const savedPace = (song: string): Pace =>
  savedSlowed().find((one) => one.song === song)?.pace ?? 1;

export function savePace(song: string, pace: Pace, manner: Manner) {
  const others = savedSlowed().filter((one) => one.song !== song);
  const slowed = pace === 1 ? others : [{ song, pace, manner }, ...others].slice(0, KEPT);
  remember(KEY, { ...saved(), slowed });
}

function isSlowed(value: unknown): value is Slowed {
  const { song, pace, manner } = (value ?? {}) as Partial<Slowed>;
  return (
    typeof song === "string" &&
    PACES.includes(pace as Pace) &&
    Number.isInteger(manner?.shift) &&
    typeof manner?.speed === "number" &&
    manner.speed >= LEAST &&
    manner.speed < 2
  );
}

/** El nombre interno del himno es su título, y en una dirección no queda bien. */
const EXAMPLE = "himno";
export const songIn = (address: string) => (address === EXAMPLE ? HYMN : address);

/** Dónde se ensaya una canción. Desde un repertorio, va en el tono y en el orden de ese día. */
export const rehearsalOf = (song: string, setlist?: string) =>
  `#ensayar/${song === HYMN ? EXAMPLE : song}${setlist ? `/repertorio/${setlist}` : ""}`;

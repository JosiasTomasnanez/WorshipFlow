import { type Marking, SOUNDS } from "../audio/protocol";
import type { Song } from "../song/demo";
import { inThrees } from "../song/grid";
import { recall, remember } from "../ui/memory";

/** Cómo suena el click, qué golpes marca y cuánto cuenta antes de entrar. */
export interface Click extends Marking {
  /** Compases de cuenta. */
  count: number;
}

/** De fábrica: un bip en cada golpe, y un compás de cuenta. */
export const PLAIN: Click = { sound: "beep", accent: true, every: 1, split: 1, count: 1 };

export const COUNTS = [0, 1, 2] as const;

/** Una manera de marcar. */
export interface Pattern extends Pick<Marking, "every" | "split"> {
  name: string;
}

const EVERY_BEAT: Pattern = { every: 1, split: 1, name: "Suena en cada golpe" };

/** Las que tienen sentido en ese compás, de la que menos suena a la que más. */
export function patterns(song: Pick<Song, "beatsPerBar" | "beatUnit">): readonly Pattern[] {
  if (inThrees(song)) {
    return [
      { every: 3, split: 1, name: "Uno de cada tres golpes" },
      EVERY_BEAT,
      { every: 1, split: 2, name: "Dos por golpe" },
    ];
  }
  const note = (name: string) => (song.beatUnit === 4 ? ` (${name})` : "");
  return [
    // En un compás impar, uno de cada dos caería cada vez en otro lado.
    ...(song.beatsPerBar % 2 === 0 ? [{ every: 2, split: 1, name: "Uno de cada dos golpes" }] : []),
    EVERY_BEAT,
    { every: 1, split: 2, name: `Dos por golpe${note("corcheas")}` },
    { every: 1, split: 3, name: `Tres por golpe${note("tresillos")}` },
    { every: 1, split: 4, name: `Cuatro por golpe${note("semicorcheas")}` },
  ];
}

export const samePattern = (one: Omit<Pattern, "name">, other: Omit<Pattern, "name">) =>
  one.every === other.every && one.split === other.split;

export const sameMarking = (one: Marking, other: Marking) =>
  one.sound === other.sound && one.accent === other.accent && samePattern(one, other);

export const CLICK = "click";

/** Cómo suena y cuánto cuenta vale para todas las canciones: es de quien toca. Qué golpes marca, no. */
export function saveClick(song: Pick<Song, "id">, click: Click) {
  const { sound, accent, count, every, split } = click;
  remember(CLICK, { sound, accent, count });
  remember(`${CLICK} ${song.id}`, samePattern(click, PLAIN) ? null : { every, split });
}

export function savedClick(song: Pick<Song, "id" | "beatsPerBar" | "beatUnit">): Click {
  const all = read(CLICK);
  const own = read(`${CLICK} ${song.id}`);
  const chosen = { every: own.every, split: own.split } as Omit<Pattern, "name">;
  // Si después le corrigieron el compás, lo que se había elegido puede no servir más.
  const found = patterns(song).find((one) => samePattern(one, chosen)) ?? PLAIN;
  return {
    sound: SOUNDS.find((sound) => sound === all.sound) ?? PLAIN.sound,
    accent: all.accent !== false,
    count: COUNTS.find((count) => count === all.count) ?? PLAIN.count,
    every: found.every,
    split: found.split,
  };
}

/** Lo que se guardó de una canción que ya no está. */
export const forgetClick = (id: string) => remember(`${CLICK} ${id}`, null);

function read(key: string): Record<string, unknown> {
  const saved = recall(key);
  return typeof saved === "object" && saved !== null ? (saved as Record<string, unknown>) : {};
}

/** Las cuerdas al aire, de la más grave a la más aguda. Los números son las teclas, como las cuenta el MIDI. */
export const STRINGS = {
  guitar: [40, 45, 50, 55, 59, 64],
  bass: [28, 33, 38, 43],
  any: null,
} as const satisfies Record<string, readonly number[] | null>;
export type Instrument = keyof typeof STRINGS;

const NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];
export const nameOf = (key: number) => NAMES[((key % 12) + 12) % 12] as string;

/** Hasta acá está afinada: nadie oye una diferencia más chica. En centésimos de semitono. */
export const CLOSE = 5;

export interface Reading {
  /** A qué nota se la quiere llevar. */
  key: number;
  /** Cuánto le falta: negativo es que está baja. */
  cents: number;
}

/** A cuál de las cuerdas se parece más, o a cuál de todas las notas si no es de ninguna en especial. */
export function towards(height: number, instrument: Instrument): Reading {
  const strings: readonly number[] | null = STRINGS[instrument];
  const key = strings
    ? strings.reduce((best, one) => (Math.abs(one - height) < Math.abs(best - height) ? one : best))
    : Math.round(height);
  return { key, cents: Math.round((height - key) * 100) };
}

/** Cómo quiere leer cada uno la canción. Es de quien mira: no cambia nada en las demás pantallas. */
import { recall, remember } from "../ui/memory";
import { NOTE, pitch } from "./chord";
import { type Notation, plain, spell } from "./chords";
import type { Section, Song } from "./demo";
import { notesOf } from "./key";

const SHOWS = ["both", "lyrics", "chords"] as const;
/** La letra con sus acordes, o una sola de las dos cosas. */
export type Show = (typeof SHOWS)[number];

export interface Reading {
  show: Show;
  /** Los acordes por el lugar que ocupan en el tono, y no por su nombre. */
  numbers: boolean;
}

const KEY = "qué leo";

export function savedReading(): Reading {
  const { show, numbers } = (recall(KEY) ?? {}) as Partial<Reading>;
  return { show: SHOWS.find((one) => one === show) ?? "both", numbers: numbers === true };
}
export const saveReading = (reading: Reading) => remember(KEY, reading);

const DEGREES = ["1", "b2", "2", "b3", "3", "4", "b5", "5", "b6", "6", "b7", "7"];
const HIGH = "⁰¹²³⁴⁵⁶⁷⁸⁹";
/** Lo que va antes de la nota, la nota y lo demás. */
const PIECES = new RegExp(`^([[(]?)(${NOTE})(.*)$`);

/**
 * El acorde en números: en Re, «Bm7» es «6m⁷». Lo que sigue al número va en chico y arriba, o «D7» sería «17». En un
 * tono menor el uno es el del relativo mayor: así, las mismas vueltas se leen siempre igual.
 */
export function numbered(chord: string, key: string): string {
  const home = notesOf(key);
  if (home === null || !PIECES.test(chord)) return chord;
  const half = (text: string) => {
    const [, open = "", note = "", rest = text] = PIECES.exec(text) ?? [];
    const degree = note && DEGREES[((pitch(note) ?? 0) - home + 12) % 12];
    return `${open}${degree}${rest.replace(/\d/g, (digit) => HIGH[Number(digit)] as string)}`;
  };
  return chord.split("/").map(half).join("/");
}

/** Qué nota es el uno. Nada si no se sabe el tono. */
export function firstDegree(key: string): string | null {
  const home = notesOf(key);
  return home === null ? null : (NAMES[home] as string);
}
const NAMES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

const inBrackets = /\[([^\]]*)\]/g;
const each = (chords: string, change: (chord: string) => string) =>
  chords.replace(/\S+/g, (chord) => change(chord));

/** Entre dos acordes, más lugar que entre dos palabras. */
const APART = "\u2003";
/** Un renglón en el que sigue el mismo acorde. */
const SAME = "—";

/** La canción como la quiere leer quien mira. Los acordes ya están en el tono en el que los va a tocar: `key`. */
export function dressed(
  song: Song,
  { show, numbers }: Reading,
  notation: Notation,
  key = song.key,
): Song {
  const counted = numbers && notesOf(key) !== null;
  if (show === "both" && !counted) return song;
  const write = (chord: string) => (counted ? numbered(chord, key) : chord);
  const line = (text: string) => {
    if (show === "lyrics") return plain(text).replace(/\s+/g, " ").trim();
    if (show === "both")
      return text.replace(inBrackets, (_, one: string) => `[${each(one, write)}]`);
    // Van en el lugar de la letra, que ya no pasa por quien escribe los acordes.
    const chords = [...text.matchAll(inBrackets)].flatMap(
      ([, one = ""]) => one.match(/\S+/g) ?? [],
    );
    return chords.map((chord) => spell(write(chord), notation)).join(APART) || SAME;
  };
  const section = (one: Section): Section => ({
    ...one,
    lines: one.lines.map(({ text, bar }) => ({ text: line(text), bar })),
    chords: one.chords.map((bar) => each(bar, write)),
  });
  return { ...song, sections: song.sections.map(section) };
}

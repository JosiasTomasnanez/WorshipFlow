import { parseLyricLine } from "@libretracks/chordChart";
import { recall, remember } from "../ui/memory";

/** Cómo se escriben los acordes: C D E, o Do Re Mi. */
export type Notation = "letters" | "latin";

const KEY = "acordes";
export const savedNotation = (): Notation => (recall(KEY) === "latin" ? "latin" : "letters");
export const saveNotation = (notation: Notation) => remember(KEY, notation);

const LATIN: Record<string, string> = {
  C: "Do",
  D: "Re",
  E: "Mi",
  F: "Fa",
  G: "Sol",
  A: "La",
  B: "Si",
};

export const spell = (chord: string, notation: Notation) =>
  notation === "letters"
    ? chord
    : chord.replace(/(^|\/)([A-G])/g, (_, before: string, note: string) => before + LATIN[note]);

/** Un pedazo de palabra con el acorde que cae justo ahí. */
export interface Syllable {
  chord: string | null;
  text: string;
}

/**
 * Separa un renglón en palabras, y cada palabra donde cambia el acorde. Así al cortar el renglón
 * en una pantalla angosta ningún acorde se despega de su sílaba.
 */
export function words(line: string): Syllable[][] {
  const result: Syllable[][] = [];
  let word: Syllable[] = [];
  for (const { chord, text } of parseLyricLine(line)) {
    for (const [index, part] of (text.match(/\S*\s|\S+/g) ?? [""]).entries()) {
      word.push({ chord: index === 0 ? chord : null, text: part });
      if (/\s$/.test(part)) {
        result.push(word);
        word = [];
      }
    }
  }
  if (word.length > 0) result.push(word);
  return result;
}

/** El renglón sin acordes, para leer o mostrar en chico. */
export const plain = (line: string) => line.replace(/\[[^\]]*\]/g, "");

/** Los tonos: cómo se llaman, y cómo cambian los acordes al pasar de uno a otro. */
import { keyPrefersFlats, transposeChord } from "@libretracks/chordNotation";

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Los doce, desde Do, como se los nombra en la iglesia. */
const MAJOR = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"].map(
  (note) => `${note}m`,
);
export const keysOf = (minor: boolean) => (minor ? MINOR : MAJOR);

export const isMinor = (key: string) => /^[A-G][#b]?m/.test(key);

/** "F#m" y "Gb" dan la misma nota: 6. Si no se sabe el tono, ninguna: podría chocar con la canción. */
export function tonic(key: string): number | null {
  const [, note, accidental] = /^([A-G])([#b]?)/.exec(key) ?? [];
  if (!note) return null;
  const shift = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  return ((LETTERS[note] ?? 0) + shift + 12) % 12;
}

/** El mismo tono con el nombre que usa todo el mundo: a Si bemol nadie le dice La sostenido. */
export function usualName(key: string): string {
  const note = tonic(key);
  return note === null ? key : (keysOf(isMinor(key))[note] as string);
}

/** El tono que queda tantos semitonos más arriba. Negativo es más abajo. */
export function raised(key: string, semitones: number): string {
  const note = tonic(key);
  if (note === null || semitones === 0) return key;
  return keysOf(isMinor(key))[(note + (semitones % 12) + 12) % 12] as string;
}

/** Cuántos semitonos hay de un tono al otro por el camino más corto, de -6 a 5. */
export function distance(from: string, to: string): number {
  const [here, there] = [tonic(from), tonic(to)];
  return here === null || there === null ? 0 : ((there - here + 18) % 12) - 6;
}

/** Acordes sueltos, separados por espacios. `key` es el tono al que van: de él sale si se escribe Bb o A#. */
export const raisedChords = (chords: string, semitones: number, key: string) =>
  semitones === 0
    ? chords
    : chords.replace(/\S+/g, (chord) => transposeChord(chord, semitones, keyPrefersFlats(key)));

/** Un renglón de letra, con los acordes entre corchetes. */
export const raisedLine = (line: string, semitones: number, key: string) =>
  line.replace(/\[([^\]]*)\]/g, (_, chords: string) => `[${raisedChords(chords, semitones, key)}]`);

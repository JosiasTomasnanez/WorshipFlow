/** Qué es un acorde, y cómo se lo pasa a otro tono. */

const LATIN = ["Do", "Re", "Mi", "Fa", "Sol", "La", "Si"];
/** «Fadd9» es un acorde de F, no de Fa. */
export const NOTE = "(?:Do|Re|Mi|Fa(?!dd|ug)|Sol|La|Si|[A-G])(?:##|bb|#|b|♯|♭)?";

const NUMBER = "(?:13|11|10|9|7|6|5|4|3|2)";
/** Lo que se le puede agregar: «b5», «#11», «add9», «sus4», «no3». */
const EXTRA = `(?:[#+♯b♭-]?${NUMBER}|(?:maj|M|Δ)${NUMBER}?|sus${NUMBER}?|(?:add|no|omit)${NUMBER}|alt|aug|dim)`;
/**
 * Lo primero después de la nota: si es menor, disminuido o aumentado. «Cmi7» y «Cma7» son costumbre en inglés: con
 * Do Re Mi serían palabras, como «Rema» o «Lama».
 */
const MOOD = `(?:maj|min|(?<=[A-G][#b♯♭]?)(?:mi|ma(?=\\d))|dim|aug|m|M|Δ|°|º|ø|\\+|-)`;
const CHORD = new RegExp(
  `^${NOTE}${MOOD}?(?:${EXTRA}|\\(${EXTRA}(?:[,/ ]?${EXTRA})*\\)|/${EXTRA})*(?:/${NOTE})?\\*?$`,
);

/** Como lo escriban: `F#m7`, `Fa#m7`, `(D/F#)`. */
export const isChord = (word: string) =>
  CHORD.test(/^(?:\((.+)\)|\[(.+)\])$/.exec(word)?.slice(1).find(Boolean) ?? word);

/** Lo que puede ir entre acordes sin ser uno: barras, «%», «x2», «N.C.». */
export const isBetweenChords = (word: string) =>
  /^(?:[|:]+|[-–—/.%*•]+|\(?(?:[x×]\d{1,2}|\d{1,2}[x×])\)?|n\.?c\.?)$/i.test(word);

const LETTERS = "CDEFGAB";
const HEIGHTS = [0, 2, 4, 5, 7, 9, 11];

/** A qué altura está una nota, de 0 a 11, desde Do. */
export function pitch(note: string): number | null {
  const [, name = "", signs = ""] = /^(Do|Re|Mi|Fa|Sol|La|Si|[A-G])([#b♯♭]*)$/.exec(note) ?? [];
  if (!name) return null;
  const letter = name.length > 1 ? LATIN.indexOf(name) : LETTERS.indexOf(name);
  const shift = [...signs].reduce((sum, sign) => sum + (/[#♯]/.test(sign) ? 1 : -1), 0);
  return ((HEIGHTS[letter] as number) + shift + 24) % 12;
}

/** De quinta en quinta, cada tono tiene un sostenido más que el anterior: Do está en el 0. */
const FIFTHS = "FCGDAEB";
/** Dónde está en esa fila el sostenido de cada tecla negra. */
const SHARPS: Record<number, number> = { 1: 7, 3: 9, 6: 6, 8: 8, 10: 10 };

/**
 * Cómo se llama una nota en un tono. La tecla entre La y Si es Si bemol en Do, y La sostenido en Si. `bass` es la que
 * va después de la barra: ahí Mi con Sol sostenido es mucho más común que un La bemol.
 */
function called(height: number, key: string, bass: boolean): string {
  const natural = HEIGHTS.indexOf(height);
  if (natural >= 0) return LETTERS[natural] as string;
  const [, letter = "C", sign, minor] = /^([A-G])([#b])?(m(?!aj))?/.exec(key) ?? [];
  // Un tono menor se escribe como su relativo mayor: La menor, como Do.
  const home =
    FIFTHS.indexOf(letter) - 1 + (sign === "#" ? 7 : sign === "b" ? -7 : 0) - (minor ? 3 : 0);
  const sharp = (SHARPS[height] as number) <= home + 7 + (bass ? 1 : 0) + (minor ? 1 : 0);
  const white = LETTERS[HEIGHTS.indexOf(sharp ? height - 1 : height + 1)];
  return `${white}${sharp ? "#" : "b"}`;
}

const NOTES = new RegExp(`(^[[(]?|/)(${NOTE})`, "g");

/** Un acorde tantos semitonos más arriba, escrito como se usa en `key`. Lo que no es un acorde vuelve igual. */
export function transposed(chord: string, semitones: number, key: string): string {
  if (!isChord(chord)) return chord;
  return chord.replace(NOTES, (_, before: string, note: string) => {
    const height = ((((pitch(note) ?? 0) + semitones) % 12) + 12) % 12;
    const name = called(height, key, before === "/");
    const latin = /^(?:Do|Re|Mi|Fa|Sol|La|Si)/.test(note);
    return before + (latin ? LATIN[LETTERS.indexOf(name[0] as string)] + name.slice(1) : name);
  });
}

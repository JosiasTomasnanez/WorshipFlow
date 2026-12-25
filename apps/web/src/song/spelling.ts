/** Un mismo acorde se escribe de muchas maneras: «DO7+», «C7M» y «CM7» son el que acá va como «Cmaj7». */

import { isChord } from "@libretracks/chordNotation";

// «Fadd9» es un acorde de F, no de Fa.
const NOTE = "(?:Do|Re|Mi|Fa(?!dd|ug)|Sol|La|Si|[A-G])(?:##|bb|#|b|♯|♭)?";
const PARTS = new RegExp(`^(${NOTE})(.*?)(\\/${NOTE})?(\\*?)$`);

/** Lo que va después de la nota. Cada una se fija en lo que dejó la anterior. */
const KINDS: readonly [RegExp, string][] = [
  // «C#o7», «Bº», «Cdism».
  [/^(?:º|o(?=7)|dis(?:m(?:inuido)?)?(?![a-z]))/, "°"],
  [/^aum(?:entado)?/, "+"],
  // «RE7/4», «LAm7/9», «MI7/9-»: lo que se le agrega, después de una barra como si fuera un bajo.
  [/\/(\d{1,2}[+-]?M?)(?=$|[/(])/g, "($1)"],
  [/\(7(?:M|\+)\)/g, "(maj7)"],
  [/\((\d{1,2})-\)|\(-(\d{1,2})\)/g, "(b$1$2)"],
  [/\((\d{1,2})\+\)|\(\+(\d{1,2})\)/g, "(#$1$2)"],
  [/([\dm])-(5|9|13)(?!\d)/g, "$1(b$2)"],
  [/([\dm])\+(5|9|11)(?!\d)/g, "$1(#$2)"],
  // «SIm5-/7» y «DO5+».
  [/^m5-\(7\)/, "m7(b5)"],
  [/^(m?)5-|^-5/, "$1(b5)"],
  [/^5\+|^\+5/, "+"],
  [/^m(?:7M|7\+|M7|\(maj7\))/, "m(maj7)"],
  // Visto de lejos, «CM7» se confunde con «Cm7».
  [/^(?:7M|7\+|M7|maj7\+)/, "maj7"],
  [/^M(?!\d)/, ""],
  [/^maj7(\d+)/, "maj7($1)"],
];

/** Como lo entienden todos. Lo que no es un acorde vuelve igual. */
export function usual(word: string): string {
  const [, open, inside, close] = /^([[(])(.+)([\])])$/.exec(word) ?? [];
  if (inside) return `${open}${usual(inside)}${close}`;
  // En los cancioneros viejos van en mayúscula: «RE», «SIm», «FA#».
  const text = word.replace(
    /(^|\/)(DO|RE|MI|FA|SOL|LA|SI)/g,
    (_, before: string, note: string) => before + note[0] + note.slice(1).toLowerCase(),
  );
  const [, root, kind = "", bass = "", mark = ""] = PARTS.exec(text) ?? [];
  if (!root) return isChord(text) ? text : word;
  // Una `o` suelta puede ser una palabra. Con un sostenido adelante, no.
  const said = /[#b♯♭]$/.test(root) ? kind.replace(/^o$/, "°") : kind;
  const neat = KINDS.reduce((all, [from, to]) => all.replace(from, to), said);
  const chord = `${root}${neat}${bass}${mark}`;
  return isChord(chord) ? chord : word;
}

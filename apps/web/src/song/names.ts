/** Los nombres que se les ponen a las partes de una canción, en castellano, inglés y portugués. */

/** Lo que tienen en común dos partes que son lo mismo con otro nombre: «Coro», «Estribillo», «Chorus». */
export type Family =
  | "intro"
  | "verse"
  | "pre_chorus"
  | "chorus"
  | "post_chorus"
  | "bridge"
  | "instrumental"
  | "solo"
  | "vamp"
  | "breakdown"
  | "free"
  | "rap"
  | "acapella"
  | "tag"
  | "end";

export interface Meaning {
  family: Family;
  /** «Verso 2» es el 2. */
  number: number | null;
}

const CHORUS = "coros?|chorus|choruses|estribillos?|estribilho|refran|refrao|refrain";
/** Sin tildes y en minúscula. Se busca en orden: «pre coro» no es un coro. */
const NAMES: readonly [Family, string][] = [
  ["pre_chorus", `(?:pre|sub|ante) ?(?:${CHORUS})`],
  ["post_chorus", `(?:post?|pos) ?(?:${CHORUS})`],
  ["chorus", `${CHORUS}|hook`],
  ["verse", "versos?|verses?|estrofas?|estrofes?|coplas?"],
  ["instrumental", "(?:puente|ponte|bridge|coro|chorus|intermedio) instrumental"],
  ["instrumental", "instrumental(?: break)?|interludios?|interludes?|turnaround|riff"],
  ["bridge", "puentes?|ponte|bridges?|middle (?:8|eight)"],
  ["intro", "intro|introduccion|introducao|introduction|entrada"],
  ["end", "(?:gran |big )?(?:final|ending)|fin|fim|end|outro|coda|salida|saida|cierre"],
  ["tag", "tag"],
  [
    "solo",
    "solos?(?: (?:de |do |da )?(?:guitarra|violao|piano|teclado|bajo|bateria|saxo?|violin))?",
  ],
  ["solo", "(?:guitar|piano|keys|bass|drum|sax) solo"],
  ["vamp", "vamp"],
  ["breakdown", "breakdown|break|drop"],
  ["free", "espontane[ao]s?|spontaneous|ministracion|ministracao"],
  ["rap", "rap"],
  ["acapella", "a ?cap+el+a"],
];

/** Lo que se le agrega a un nombre sin que cambie qué es: «Último coro», «Coro final», «Puente suave». */
const BEFORE = "(?:(?:ultim[ao]|last|final|gran|big|primer|otro|nuevo) )?";
const AFTER =
  "(?: (?:final|finales|suave|fuerte|completo|entero|corto|largo|acustico|a ?capella|down|big|soft|out))?";
const NUMBER = "(?: ?(?:n[°º]?|#|°|º)? ?(\\d{1,2}|i{1,3}|iv|vi{0,3})| ([a-d]))?";
/** «Verso 1 y 2»: vale por el primero. */
const MORE = "(?: ?(?:y|e|&|/|,|and) ?\\d{1,2})?";

const WHOLE = NAMES.map(
  ([family, names]) =>
    [family, new RegExp(`^${BEFORE}(?:${names})${NUMBER}${MORE}${AFTER}$`)] as const,
);

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii"];

/** Abreviado, como se anota un orden: «V1 PC C V2». Suelto no se entiende: «C» también es un acorde. */
const SHORT: readonly [Family, RegExp][] = [
  // «E1» es la primera estrofa. «E» sola, en inglés, el final.
  ["verse", /^(?:v|vs|ver|est|estr|e(?= ?\d)) ?(\d{1,2})?$/],
  ["pre_chorus", /^(?:p|pc|pre|prec) ?(\d{1,2})?$/],
  ["chorus", /^(?:c|ch|co|cho|estrib|ref|r) ?(\d{1,2})?$/],
  ["bridge", /^(?:b|br|pte|pu|brg) ?(\d{1,2})?$/],
  ["intro", /^(?:i|in) ?(\d{1,2})?$/],
  ["instrumental", /^(?:inst|instr|int|interl) ?(\d{1,2})?$/],
  ["tag", /^t ?(\d{1,2})?$/],
  ["end", /^(?:o|out|e|f) ?(\d{1,2})?$/],
];

const simple = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[-_.\s]+/g, " ")
    .trim();

/** Qué parte es, por su nombre entero. Si dice otra cosa, `null`: puede ser un renglón de la letra. */
export function meaningOf(name: string): Meaning | null {
  const text = simple(name);
  for (const [family, whole] of WHOLE) {
    const [found, number, letter] = whole.exec(text) ?? [];
    if (found === undefined) continue;
    if (letter) return { family, number: "abcd".indexOf(letter) + 1 };
    if (!number) return { family, number: null };
    return { family, number: Number(number) || ROMAN.indexOf(number) + 1 };
  }
  return null;
}

/** Lo mismo, en una lista de partes, donde se suelen abreviar. */
export function meaningInList(name: string): Meaning | null {
  const text = simple(name);
  for (const [family, short] of SHORT) {
    const [found, number] = short.exec(text) ?? [];
    if (found !== undefined) return { family, number: number ? Number(number) : null };
  }
  return meaningOf(name);
}

const PLAYED = new Set<Family>([
  ...(["intro", "instrumental", "solo", "vamp", "breakdown", "free", "end"] as const),
]);
/** Suele ir sin letra. */
export const isPlayed = (family: Family) => PLAYED.has(family);

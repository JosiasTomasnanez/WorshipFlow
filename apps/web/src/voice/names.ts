/**
 * Lo que la voz sabe decir, y cómo puede venir escrito. Cada equipo le pone a sus partes el nombre que quiere:
 * vale lo primero que se entienda, así «Último coro» se anuncia como «Coro».
 */
const SPOKEN: readonly [string, RegExp][] = [
  ["pre-coro", /(?:pre|sub)[\s-]*(?:coro|chorus|estribillo)/],
  ["post-coro", /post?[\s-]*(?:coro|chorus|estribillo)/],
  ["coro", /coro|chorus/],
  ["estribillo", /estribillo|refr(?:an|ain|ao)\b/],
  ["verso", /verso|verse/],
  ["estrofa", /estrofa/],
  ["puente", /puente|bridge/],
  ["interludio", /interlud/],
  ["instrumental", /instrumental/],
  ["intro", /\bintro/],
  ["final", /\b(?:final|fin|salida|outro|ending|coda)\b/],
  ["tag", /\btag\b/],
  ["solo", /\bsolo\b/],
  ["espontaneo", /espontaneo/],
  ["ministracion", /ministracion/],
  ["oracion", /oracion/],
  ["parte", /\bparte\b/],
  // «Click y pad»: lo que cambia es que entra el pad.
  ["pad", /\b(?:click y )?pad\b/],
  ["click", /\bclick\b/],
];

/** «2», «dos» o «II». Pero «x2» y «2 veces» son cuántas van, no cuál es. */
const NUMBER = /^[\s.#-]*(?:(\d{1,2})(?!\d|\s*(?:x|veces)\b)|([a-z]+)\b)/;
const WORDS = ["", "uno", "dos", "tres", "cuatro", "cinco", "seis"];
const ROMAN = ["", "i", "ii", "iii", "iv", "v", "vi"];

/** Sin acentos ni mayúsculas, que se olvidan o se ponen de más. */
export const plainName = (name: string) =>
  name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Cómo se escriben las que llevan acento. */
const ACCENTED: Record<string, string> = {
  espontaneo: "Espontáneo",
  ministracion: "Ministración",
  oracion: "Oración",
};

/** Una palabra para grabar: con qué clave se guarda y cómo se la muestra. */
export interface Wording {
  key: string;
  name: string;
  /** La voz de la app también la sabe. */
  known: boolean;
}

/**
 * Qué hay que decir para anunciar una parte que se llama así. Todos los nombres que la voz diría igual son la
 * misma palabra, y los que no conoce se dicen tal cual.
 */
export function wordingOf(name: string): Wording | null {
  const own = name.replace(/\s+/g, " ").trim();
  const known = spokenAs(own, (word) => !word.endsWith(" 0"));
  if (!known) return own === "" ? null : { key: plainName(own), name: own, known: false };
  const [, base = known, number = ""] = /^(.*?)( \d+)?$/.exec(known) ?? [];
  return {
    key: known,
    name: (ACCENTED[base] ?? base.charAt(0).toUpperCase() + base.slice(1)) + number,
    known: true,
  };
}

/** Con qué palabra anuncia la voz una parte que se llama así, entre las que tiene. */
export function spokenAs(name: string, has: (word: string) => boolean): string | null {
  const text = plainName(name);
  const [first] = SPOKEN.flatMap(([word, pattern]) => {
    const found = pattern.exec(text);
    return found ? [{ word, at: found.index, end: found.index + found[0].length }] : [];
  }).sort((one, other) => one.at - other.at);
  if (!first) return null;
  const [, digits, letters = ""] = NUMBER.exec(text.slice(first.end)) ?? [];
  const number = Number(digits ?? Math.max(WORDS.indexOf(letters), ROMAN.indexOf(letters), 0));
  const numbered = `${first.word} ${number}`;
  if (has(numbered)) return numbered;
  // «Parte», a secas, no dice nada.
  return first.word !== "parte" && has(first.word) ? first.word : null;
}

/** Una letra pegada como venga: con las costumbres de cada sitio, y con lo que se pierde al copiarla. */

import { LONGEST_NAME } from "./arrangement";
import { isBetweenChords, isChord } from "./chord";
import { meaningInList, meaningOf } from "./names";
import { usual } from "./spelling";

/** Dónde empieza una parte, y cuántas veces seguidas se toca. */
export interface Title {
  label: string;
  times: number;
}

/** Un renglón: un título, o el texto como se escribe en papel. */
export type Written = string | Title;

export interface Sheet {
  rows: Written[];
  /** El orden, si estaba anotado aparte: «V1, C, V2, C x2». */
  order: Title[] | null;
}

export const isTitle = (row: Written): row is Title => typeof row !== "string";
export const isMusic = (word: string) => isChord(usual(word)) || isBetweenChords(word);

/** «Tono: Sol», «72 bpm», «Capo 2»: cosas que se anotan y no se cantan. */
export const NOTED =
  /^(?:(?:tempo|bpm|tono|tonalidade?|tom|key|clave|capo(?:traste)?|cejilla|cejuela|comp[aá]s|time|m[eé]trica|ritmo|afina(?:ci[oó]n|[cç][aã]o)|flow|orden|estructura|secuencia|forma|arreglo|ccli)\b|\d{2,3}\s*bpm\b|\d\/\d\b)/i;
export const BY =
  /^(?:autor(?:es|a)?|artistas?|int[eé]rpretes?|letra(?: y m[uú]sica)?|m[uú]sica|por|by)\s*:?\s+(?=\S)/i;

/** «x2», «(2 veces)», «bis». */
const TIMES =
  /(?:^|[\s.,:;-]|(?=\())\(?\s*(?:[x×]\s?(\d{1,2})|(\d{1,2})\s?(?:[x×]|veces|vezes|times)|(bis))(?![\p{L}\d])\s*\)?/iu;
const MOST_TIMES = 8;

/** Lo que dice sin las veces que se repite, y cuántas son. */
export function counted(text: string): [rest: string, times: number] {
  const [mark, before, after, twice] = TIMES.exec(text) ?? [];
  if (!mark) return [text, 1];
  const times = Number(before ?? after ?? (twice ? 2 : 1));
  return [text.replace(mark, " "), Math.min(MOST_TIMES, Math.max(1, times))];
}

// Los títulos

/** Lo que se pone alrededor de un título para que se vea. */
const EDGES = /^[\s/|=*~•·>_.:–—-]+|[\s/|=*~•·>_.:–—-]+$/g;
const ORDINALS: [RegExp, number][] = [
  [/^(?:primer[ao]?|primeir[ao]|1(?:ª|º|a|ra|era?|ro)\.?)\s+/i, 1],
  [/^(?:segund[ao]|2(?:ª|º|a|da|do)\.?)\s+/i, 2],
  [/^(?:tercer[ao]?|terceir[ao]|3(?:ª|º|a|ra|er|ro)\.?)\s+/i, 3],
  [/^(?:cuart[ao]|quart[ao]|4(?:ª|º|a|ta|to)\.?)\s+/i, 4],
  [/^(?:quint[ao]|5(?:ª|º|a|ta|to)\.?)\s+/i, 5],
];

const titled = (label: string, times: number): Title => ({
  label: label.charAt(0).toUpperCase() + label.slice(1, LONGEST_NAME).trimEnd(),
  times,
});

/** «PUENTE» es «Puente». Mezclado, queda como lo escribieron. */
const calm = (text: string) => (text === text.toUpperCase() ? text.toLowerCase() : text);

/** Un nombre de parte de los que se usan siempre. */
function known(text: string): string | null {
  for (const [ordinal, number] of ORDINALS) {
    const noun = text.replace(ordinal, "");
    // «Primera parte» es como llaman en muchos sitios al primer verso.
    if (noun !== text) return known(`${/^parte$/i.test(noun) ? "Verso" : noun} ${number}`);
  }
  if (/^\d{1,2}$/.test(text)) return Number(text) > 0 ? `Verso ${Number(text)}` : null;
  return meaningOf(text) && calm(text);
}

/** Un título, si el renglón no dice otra cosa. */
function titleIn(row: string): Title | null {
  const [text, times] = counted(row.trim());
  const bare = text.trim().replace(EDGES, "");
  const [, open, inside] = /^([[(<{])\s*([^[\](){}<>]+?)\s*[\])>}]$/.exec(bare) ?? [];
  if (inside) {
    const [own, more] = counted(inside);
    const name = own.trim().replace(EDGES, "");
    const label = known(name);
    if (label) return titled(label, Math.max(times, more));
    // Entre corchetes no va letra: si no es un acorde, es un nombre que no conocemos.
    const isName = open === "[" && /\p{L}{2}/u.test(name) && !name.split(/\s+/).every(isMusic);
    return isName ? titled(calm(name), Math.max(times, more)) : null;
  }
  const label = known(bare);
  if (label) return titled(label, times);
  const shouted = /^\p{Lu}[\p{Lu}\d\s-]{2,23}:$/u.test(row.trim()) && !NOTED.test(bare);
  return shouted && !bare.split(/\s+/).every(isMusic) ? titled(calm(bare), times) : null;
}

const AGAIN =
  /^\(?\s*(?:repetir|repite|repetimos|se\s+repite|volver\s+a|vuelve\s+a|repeat)l?\s+(?:el\s+|la\s+|al\s+)?(.+?)\s*\)?$/i;
/** «Estrofa 2 (igual)»: con los acordes de la anterior, que es lo que pasa si no trae ninguno. */
const SAME = /^\(?\s*(?:igual|[ií]dem|(?:con\s+)?(?:los\s+)?mismos\s+acordes)\b.*$/i;

/** Un título que tiene algo al lado: sus acordes, una aclaración o el primer renglón. */
function opened(row: string, shouts: boolean): Written[] | null {
  const again = AGAIN.exec(row.trim())?.[1];
  const title = titleIn(again ?? row);
  if (title) return [title];
  const own = row.trim();
  const [, name = "", after] = /^(\[[^\]]{2,40}\])\s*[:.-]?\s*(\S.*)$/.exec(own) ?? [];
  if (after && !isChord(name)) {
    const head = titleIn(name);
    const chords = tidyMusic(after);
    if (head && (chords || known(name.slice(1, -1)))) return beside(head, after, true, false);
  }
  const words = [...own.matchAll(/\S+/g)];
  for (let size = Math.min(4, words.length - 1); size > 0; size--) {
    const last = words[size - 1];
    const next = words[size]?.index ?? 0;
    const head = own.slice(0, (last?.index ?? 0) + (last?.[0].length ?? 0));
    const found = known(counted(head)[0].replace(EDGES, "")) && titleIn(head);
    if (!found) continue;
    const marked = /[:.)\]-]$/.test(head) || /^[:–—|-]/.test(own.slice(next));
    const loud = shouts && own === own.toUpperCase() && words.length - size <= 3;
    const all = beside(found, own.slice(next), marked && !/^\d/.test(head), loud);
    if (all) return all;
  }
  return null;
}

function beside(title: Title, text: string, marked: boolean, loud: boolean): Written[] | null {
  // «INTRO PIANOS: C G» también dice sus acordes.
  const chords = tidyMusic(text) ?? tidyMusic(text.replace(/^[^:|]{1,20}:/, ""));
  if (chords) return [title, chords.trimStart()];
  if (/^\(.*\)$/.test(text) || SAME.test(text)) {
    return [{ ...title, times: Math.max(title.times, counted(text)[1]) }];
  }
  if (marked) return [title, text.replace(/^[:–—|\s-]+/, "")];
  return loud ? [title] : null;
}

// Los acordes

/** Un renglón que son solo acordes, cada uno en su lugar. Las veces que se repite van al final. */
function tidyMusic(row: string): string | null {
  const [once, times] = counted(row);
  const text = once
    .replace(/^(\s*)\((.*\s.*)\)\s*$/, "$1 $2")
    .replace(/[,;→]|->/g, (mark) => " ".repeat(mark.length));
  // Cada uno queda donde estaba, aunque el anterior haya cambiado de largo.
  let longer = 0;
  const words = text.split(/(\s+|\|)/).map((word) => {
    if (word && !word.trim()) {
      const room = Math.max(1, word.length - longer);
      longer -= word.length - room;
      return " ".repeat(room);
    }
    const chord = usual(word);
    longer += chord.length - word.length;
    return chord;
  });
  const music = words.filter((word) => word.trim());
  if (!music.some(isChord) || !music.every(isMusic)) return null;
  // «La la la» se canta.
  if (music.length > 1 && music.every((word) => word === "La")) return null;
  const all = words.join("");
  // Entre barras nunca hay letra abajo. Si no, cada acorde tiene que seguir arriba de su sílaba.
  const neat = all.includes("|") ? all.replace(/\s*\|\s*/g, " | ").trim() : all.trimEnd();
  return times > 1 ? `${neat} x${times}` : neat;
}

/** Los acordes de adentro de un renglón que se canta: «[SOL]Santo», «(G)Santo». */
const innerChords = (row: string) =>
  row.replace(/\[([^\]\s]{1,16})\]/g, (whole, name: string) => {
    const chord = usual(name);
    return isChord(chord) ? `[${chord}]` : whole;
  });
const ROUND = /\(((?:[A-G]|DO|RE|MI|FA|SOL|LA|SI|Do|Re|Mi|Sol|La|Si)[^()\s]{0,9})\)(?=\S)/g;
const hasRound = (row: string) =>
  [...row.matchAll(ROUND)].some(([, name = ""]) => isChord(usual(name)));

// Lo que no se canta

/** Un renglón de tablatura: «e|--0--2--|». */
const isTab = (row: string) =>
  /^\s*(?:[a-g][#b]?|mi|la|re|sol|si)?\s*[|:]?[-–—\d\shpbrxtv~/\\()|.*<>=^]+$/i.test(row) &&
  /[-–—]{2}.*[-–—|]/.test(row);
/** Rayas y asteriscos para separar. */
const isLine = (row: string) => !/[\p{L}\d%|]/u.test(row);
const ORDER =
  /^\s*(?:flow|orden|estructura|secuencia|forma|mapa|roadmap|sequence|arrangement|arreglo)\s*:\s*(\S.*)$/i;

/** «V1 C V2 C», «Intro, Verso 1, Coro x2». Solo si se entiende casi todo. */
function orderIn(text: string): Title[] | null {
  const apart = /[,;>→|–—]|\s[-/]\s/.test(text);
  const items = text.split(apart ? /[,;>→|–—]|\s[-/]\s/ : /\s+/).filter((item) => item.trim());
  const all = items.flatMap((item) => {
    const [name, times] = counted(item);
    const label = name.replace(EDGES, "").trim();
    return label && (known(label) || meaningInList(label)) ? { label, times } : [];
  });
  return all.length > 1 && all.length >= items.length / 2 ? all : null;
}

/** Lo que agregan los que copian de un chat o de una nota: negritas, dibujitos, la hora de cada renglón. */
const plainRow = (row: string) =>
  row
    .replace(/^\s*(?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/, "")
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u20E3|[♩♪♫♬]/gu, "")
    .replace(/^(\s*)(?:#{1,6}|>)\s+(?=\S)/, "$1")
    .replace(/(^|[\s([])([*_~]{1,3})(\S|\S.*?\S)\2(?=$|[\s)\]:;,.!?])/g, "$1$3");

const tabbed = (row: string) => {
  let all = "";
  for (const char of row) all += char === "\t" ? " ".repeat(8 - (all.length % 8)) : char;
  return all;
};

// ChordPro

const DIRECTIVE = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i;
const PLACES: Record<string, string> = {
  verse: "Verso",
  v: "Verso",
  chorus: "Coro",
  c: "Coro",
  bridge: "Puente",
  b: "Puente",
};

/** «start_of_chorus», o corto: «soc». */
const OPENS = /^(?:start_of_(.+)|so([a-z]))$/;
/** Lo que no es letra: dibujos de guitarra y acordes por golpe. */
const DRAWN = new Map<string, "tab" | "grid">([
  ["t", "tab"],
  ["tab", "tab"],
  ["g", "grid"],
  ["grid", "grid"],
]);

/** Lo que dicen las órdenes entre llaves, como títulos. */
function fromDirectives(rows: readonly string[]): Written[] {
  if (!rows.some((row) => DIRECTIVE.test(row))) return [...rows];
  let inside: "tab" | "grid" | null = null;
  let chorus = "Coro";
  return rows.flatMap((row): Written[] => {
    const [whole, command = "", value = ""] = DIRECTIVE.exec(row) ?? [];
    if (!whole) {
      if (inside === "tab" || /^\s*#/.test(row)) return [];
      // «| G . . . | C . . . |»: cada punto es un golpe.
      return [inside === "grid" ? row.replace(/(^|\s)\.(?=\s|$)/g, "$1 ") : row];
    }
    const name = command.toLowerCase();
    const place = OPENS.exec(name)?.slice(1).find(Boolean);
    const drawn = place && DRAWN.get(place);
    if (drawn) inside = drawn;
    else if (place) {
      const [, quoted] = /label\s*=\s*"([^"]*)"/.exec(value) ?? [];
      const label = quoted ?? (/=/.test(value) ? "" : value);
      const title = titled(label || (PLACES[place] ?? calm(place.replaceAll("_", " "))), 1);
      if (PLACES[place] === "Coro") chorus = title.label;
      return [title];
    } else if (name === "chorus") return [titled(value || chorus, 1)];
    else if (name === "section") return value ? [titled(value, 1)] : [];
    else if (/^(?:comment(?:_italic|_box)?|c|ci|cb|highlight)$/.test(name)) {
      const title = titleIn(value);
      return title ? [title] : [];
    } else if (/^(?:end_of_|eo)/.test(name)) inside = null;
    return name.startsWith("e") ? [""] : [];
  });
}

// Todo junto

/** La hoja en limpio: títulos, renglones de acordes arriba de su letra, y nada más. */
export function cleaned(text: string): Sheet {
  const source = text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2000-\u200a\u202f]/g, " ")
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, "")
    .split("\n")
    .map((row) => plainRow(tabbed(row)));
  let order: Title[] | null = null;
  const round = source.filter(hasRound).length > 1;
  const shouts = source.some((row) => /\p{Ll}/u.test(row) && !tidyMusic(row) && !titleIn(row));
  const rows: Written[] = [];
  for (const row of fromDirectives(source)) {
    if (isTitle(row)) {
      rows.push(row);
      continue;
    }
    const listed = orderIn(ORDER.exec(row)?.[1] ?? "");
    if (listed) order = listed;
    else if (isTab(row) || /^\s*```/.test(row)) continue;
    else if (isLine(row)) rows.push("");
    else if (!counted(row)[0].trim()) {
      // «(x2)» solo, abajo de una parte o de su título: se toca entera otra vez.
      const last = rows.findLast(isTitle);
      if (last) last.times = Math.max(last.times, counted(row)[1]);
    } else if (rows.length > 0 && isTitle(rows.at(-1) as Written) && SAME.test(row.trim()))
      continue;
    else {
      const music = tidyMusic(row);
      const sung = round ? row.replace(ROUND, (_, name) => `[${name}]`) : row;
      rows.push(...(music ? [music] : (opened(row, shouts) ?? [innerChords(sung)])));
    }
  }
  return { rows: aligned(numbered(rows)), order };
}

const isBlank = (row: Written | undefined) => row === undefined || (!isTitle(row) && !row.trim());

/** En los himnarios cada estrofa empieza con su número: «1. Santo, santo». */
function numbered(rows: readonly Written[]): Written[] {
  const NUMBER = /^\s*(\d{1,2})\s*[.)°-]+\s*(?=\p{L})/u;
  const starts = rows.flatMap((row, index) => {
    const above = rows[index - 1];
    if (isTitle(row) || !(isBlank(above) || tidyMusic(String(above)))) return [];
    const [mark, number] = NUMBER.exec(row) ?? [];
    return mark ? [{ index, mark, number: Number(number) }] : [];
  });
  const counts = starts.length > 1 && starts.every(({ number }, index) => number === index + 1);
  if (!counts) return [...rows];
  const all = [...rows];
  for (const { index, mark, number } of starts.reverse()) {
    all[index] = String(all[index]).slice(mark.length);
    const above = all[index - 1];
    const chords = !isBlank(above) && !isTitle(above as Written);
    if (chords) all[index - 1] = String(above).slice(Math.min(mark.length, indent(String(above))));
    all.splice(chords ? index - 1 : index, 0, titled(`Verso ${number}`, 1));
  }
  return all;
}
const indent = (row: string) => row.length - row.trimStart().length;

/**
 * Al copiar de un chat o de un PDF se pierden los espacios, y los acordes quedan todos juntos al principio. Se los
 * reparte entre las palabras; y si abajo hay varios renglones, entre los renglones.
 */
function aligned(rows: readonly Written[]): Written[] {
  const isWords = (row: Written | undefined): row is string =>
    row !== undefined && !isTitle(row) && row.trim() !== "" && !tidyMusic(row);
  const above = rows.flatMap((row, index) => {
    if (isTitle(row) || !tidyMusic(row) || !isWords(rows[index + 1])) return [];
    const end = rows.findIndex((later, at) => at > index && !isWords(later));
    return [{ index, row, words: rows.slice(index + 1, end < 0 ? undefined : end) as string[] }];
  });
  // Si en alguno los espacios significan algo, en todos.
  const kept = above.filter(({ row }) => /^\s|\S\s{2,}\S/.test(row)).length;
  if (kept > above.length / 3) return [...rows];
  const all: Written[][] = rows.map((row) => [row]);
  for (const { index, row, words } of above) {
    const bars = row.includes("|");
    const chords = bars
      ? row.split("|").filter((bar) => bar.trim())
      : row.split(/\s+/).filter(isChord);
    if (chords.length < 2 || /\sx\d+$/.test(row) || (bars && words.length === 1)) continue;
    const each =
      chords.length % 2 === 0
        ? Math.max(2, Math.ceil(chords.length / words.length))
        : Math.ceil(chords.length / words.length);
    all[index] = [];
    for (const [at, text] of words.entries()) {
      const from = (at * each) % (Math.ceil(chords.length / each) * each);
      const own = chords.slice(from, from + each);
      all[index + 1 + at] = [bars ? `| ${own.join(" | ")} |` : over(own, text), text];
    }
  }
  return all.flat();
}

/** Cada acorde arriba de una palabra, parejos a lo largo del renglón. */
function over(chords: readonly string[], text: string): string {
  const words = [...text.matchAll(/\S+/g)].map(({ index }) => index);
  let row = "";
  for (const [at, chord] of chords.entries()) {
    const ideal = (at * text.length) / chords.length;
    const free = words.filter((start) => start >= row.length + (row ? 1 : 0));
    const start = free.toSorted((one, other) => Math.abs(one - ideal) - Math.abs(other - ideal))[0];
    row = `${row.padEnd(start ?? row.length + 1)}${chord}`;
  }
  return row;
}

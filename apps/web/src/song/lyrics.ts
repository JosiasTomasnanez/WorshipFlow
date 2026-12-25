/** La letra y los acordes: cómo se leen de lo que pegan, y en qué compás va cada renglón. */

import { type ChartLine, parseLyricLine, serializeLyricLine } from "@libretracks/chordChart";
import { isChord } from "@libretracks/chordNotation";
import { plainToSectionLines, sectionToPlain } from "@libretracks/plainChart";
import { canonicalLabel, sectionFamily } from "@libretracks/sectionVocab";
import { assign } from "./assign";
import { type Notation, plain, spell } from "./chords";
import type { Line } from "./demo";
import { barAt, bars } from "./grid";
import { cleaned, counted, isMusic, isTitle, type Sheet, type Title } from "./paste";
import { type Recording, renamed, spanOf } from "./recording";
import { usual } from "./spelling";
import { isUnnamed } from "./suggest";

/** Lo que hay en una parte. Los compases se cuentan desde donde empieza ella. */
export interface Words {
  /** Los renglones, con los acordes entre corchetes. */
  lines: readonly Line[];
  /** Si nadie canta, los acordes de cada compás. */
  chords: readonly string[];
}

/** Un pedazo de la letra que pegaron. */
export interface Block {
  /** Cómo lo titularon: «Coro», «Verso 1». */
  label: string | null;
  lines: readonly string[];
  /** Si son solo acordes, separados en compases como venían. */
  music: Music | null;
  /** Lo mismo que `lines`, cada uno con sus compases si se sabe cómo van. */
  rows: readonly { text: string; music: Music | null }[];
}

/** Unos acordes seguidos. */
interface Music {
  bars: readonly string[];
  /** Los compases estaban marcados con barras. Si no, cada acorde va suelto. */
  marked: boolean;
}

const NOTES: Record<string, string> = {
  Do: "C",
  Re: "D",
  Mi: "E",
  Fa: "F",
  Sol: "G",
  La: "A",
  Si: "B",
};

/** Adentro van siempre en letras, y se muestran como prefieran. «Fadd9» es un acorde de F, no de Fa. */
export const inLetters = (chord: string) =>
  chord
    .replace(/^[[(](.+)[\])]$/, "$1")
    .replace(/\*$/, "")
    .replaceAll("♯", "#")
    .replaceAll("♭", "b")
    .replace(
      /(^|\/)(Do|Re|Mi|Fa(?!dd|ug)|Sol|La|Si)/g,
      (_, before: string, note: string) => before + NOTES[note],
    );

/** Un acorde escrito a mano, sin cuidar las mayúsculas: «sol», «re/fa#», «LAm». */
export function chordFrom(word: string): string | null {
  const neat = usual(word.replace(/(^|\/)[a-z]/g, (note) => note.toUpperCase()));
  const chord = inLetters(neat);
  return isChord(chord) ? chord : null;
}

const HOLD = "%";

const chordsIn = (row: string) => row.split(/\s+/).map(usual).filter(isChord).map(inLetters);

/** Los acordes de un renglón, compás por compás si están marcados. Con «x2» se tocan dos veces. */
export function musicOf(row: string): Music | null {
  const words = row.trim().split(/\s+/);
  if (!words.map(usual).some(isChord) || !words.every(isMusic)) return null;
  const marked = words.includes("|");
  const [own, times] = counted(row);
  const pieces = own.split("|");
  const once = marked
    ? pieces.filter((piece) => piece.trim()).map((piece) => chordsIn(piece).join(" "))
    : chordsIn(row);
  return { bars: Array.from({ length: times }, () => once).flat(), marked };
}

const isInline = (row: string) => parseLyricLine(row).some(({ chord }) => chord && isChord(chord));

/** Los acordes pueden ir adentro de la letra, o en el renglón de arriba. */
function linesOf(rows: readonly string[]): ChartLine[] {
  const inline = rows.filter(isInline).length;
  const above = rows.filter((row) => musicOf(row) && !isInline(row)).length;
  if (inline <= above) return plainToSectionLines(rows.join("\n"));
  return rows.map((row) => ({
    kind: "lyrics",
    segments: parseLyricLine(musicOf(row) ? onlyChords(chordsIn(row)) : row),
  }));
}

/** Un renglón sin letra. */
export const onlyChords = (names: readonly string[]) => names.map((name) => `[${name}]`).join(" ");

const together = (rows: readonly Music[]): Music => ({
  bars: rows.flatMap((row) => row.bars),
  marked: rows.some((row) => row.marked),
});

/** Los acordes en los compases que dura la parte. Marcados con barras, dan vueltas; sueltos, se reparten. */
function played({ bars, marked }: Music, count: number): string[] {
  if (marked) {
    const turns = count % bars.length === 0;
    return Array.from({ length: count }, (_, bar) => bars[turns ? bar % bars.length : bar] ?? "");
  }
  const chords: string[] = Array(count).fill("");
  for (const [index, chord] of bars.entries()) {
    const at = Math.floor((index * count) / bars.length);
    chords[at] = `${chords[at]} ${chord}`.trim();
  }
  return chords;
}

/** Los renglones, parejos a lo largo de la parte. Después se acomodan escuchando. */
const spread = (lines: readonly string[], count: number): Line[] =>
  lines.map((text, index) => ({ text, bar: Math.floor((index * count) / lines.length) }));

/** Un acorde que cayó en el espacio entre dos palabras es de la que sigue. */
const nudged = (line: string) =>
  line.replace(/((?:\[[^\]]*\])+)(\s+)(?=[^\s[])/g, (_, chords, space) => space + chords);

const lineOf = (line: ChartLine): string[] =>
  line.kind === "lyrics"
    ? [
        nudged(
          serializeLyricLine(
            line.segments.map(({ chord, text }) => ({ chord: chord && inLetters(chord), text })),
          ),
        ).trim(),
      ].filter(Boolean)
    : [];

export const isSung = (line: string) => plain(line).trim() !== "";
const said = (row: string) => row.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Un pedazo ya separado. Las barras se pierden al leerlo: se las busca en los renglones de donde salió. */
function blockOf(label: string | null, before: readonly string[]): Block {
  const own = linesOf(before).flatMap(lineOf);
  const known = new Map(before.map((row) => [chordsIn(row).join(" "), musicOf(row)] as const));
  const above = (text: string) => {
    const at = before.findIndex((row) => said(row) === said(plain(text)));
    const music = musicOf(before[at - 1] ?? "");
    return music?.marked ? music : null;
  };
  const rows = own.map((text) => {
    if (isSung(text)) return { text, music: above(text) };
    const chords = parseLyricLine(text).flatMap(({ chord }) => chord ?? []);
    return { text, music: known.get(chords.join(" ")) ?? { bars: chords, marked: false } };
  });
  const played = own.some(isSung) ? null : together(rows.flatMap(({ music }) => music ?? []));
  return { label, lines: own, music: played, rows };
}

/** Lo que va en una parte que dura tantos compases. */
export const fitted = ({ lines, music }: Block, count: number): Words =>
  music ? { lines: [], chords: played(music, count) } : { lines: spread(lines, count), chords: [] };

/** Los pedazos de una letra pegada como venga, y en qué orden se cantan. */
export interface Pasted {
  blocks: readonly Block[];
  sequence: readonly number[];
}

export const readPasted = (text: string): Pasted => separated(cleaned(text));

/** De una hoja ya en limpio. Sin títulos, los pedazos los separan los renglones en blanco. */
export function separated({ rows, order }: Sheet): Pasted {
  const titled = rows.some(isTitle);
  const chunks: { title: Title | null; rows: string[] }[] = [{ title: null, rows: [] }];
  for (const row of rows) {
    if (isTitle(row)) chunks.push({ title: row, rows: [] });
    else if (!titled && !row.trim()) chunks.push({ title: null, rows: [] });
    else chunks.at(-1)?.rows.push(row);
  }
  // El coro puede venir escrito entero cada vez.
  const blocks: Block[] = [];
  const known: Named[] = [];
  const sequence: number[] = [];
  for (const { title, rows } of chunks) {
    let block: number | undefined;
    if (rows.some((row) => row.trim())) {
      const own = blockOf(title?.label ?? null, rows);
      const same = blocks.findIndex((other) => sayings(other) === sayings(own));
      block = same < 0 ? blocks.push(own) - 1 : same;
      if (title) known.push({ label: title.label, block });
    } else if (title) block = named(title.label, known);
    // Lo que hay antes del primer título no es de ninguna parte.
    if (block === undefined || (titled && !title)) continue;
    sequence.push(...Array<number>(title?.times ?? 1).fill(block));
  }
  const listed = order && inOrder(order, known);
  return { blocks, sequence: listed ?? sequence };
}

/** Un pedazo, y cómo lo titularon. */
interface Named {
  label: string;
  block: number;
}

/** Qué dice, sin mirar los acordes ni cómo está escrito. */
const sayings = ({ label, lines, music }: Block) =>
  [label ?? "", ...(music ? lines : lines.map(plain))]
    .map((line) =>
      line
        .toLowerCase()
        .replace(/[^\p{L}\p{N}#]+/gu, " ")
        .trim(),
    )
    .join("\n");

const meaningOf = (label: string) => {
  const meaning = canonicalLabel(label, "sequence");
  return meaning && { family: sectionFamily(meaning.kind), number: meaning.number };
};

/**
 * Un título sin nada abajo repite lo que ya se escribió: «Coro» y nada más. Si ninguno se llama igual, es el último
 * de los que son lo mismo.
 */
function named(label: string, known: readonly Named[]): number | undefined {
  const same = known.findLast(
    (one) => label.localeCompare(one.label, "es", { sensitivity: "base" }) === 0,
  );
  if (same) return same.block;
  const wanted = meaningOf(label);
  const alike = known.filter((one) => {
    const own = meaningOf(one.label);
    return wanted && own && own.family === wanted.family;
  });
  const numbers = new Set(alike.map((one) => meaningOf(one.label)?.number));
  const exact = alike.findLast((one) => meaningOf(one.label)?.number === wanted?.number);
  return (exact ?? (wanted?.number === null || numbers.size === 1 ? alike.at(-1) : undefined))
    ?.block;
}

/** El orden que estaba anotado aparte. «V, C, V, C» son el primer verso y el segundo. */
function inOrder(order: readonly Title[], known: readonly Named[]): number[] | null {
  const seen = new Map<string, number>();
  const all = order.flatMap(({ label, times }) => {
    const wanted = meaningOf(label);
    const family = wanted?.family ?? "";
    const alike = known.filter((one) => meaningOf(one.label)?.family === family);
    let block = named(label, known);
    if (wanted?.number === null && new Set(alike.map((one) => one.block)).size > 1) {
      const time = seen.get(family) ?? 0;
      seen.set(family, time + 1);
      block = alike[Math.min(time, alike.length - 1)]?.block;
    }
    // En inglés «P» es el pre coro. En castellano suele ser el puente.
    if (block === undefined && /^p$/i.test(label)) block = named("Puente", known);
    return block === undefined ? [] : Array<number>(times).fill(block);
  });
  return all.length > 1 ? all : null;
}

/** Qué pedazo va en cada parte. Lo que eligieron vale, y lo demás se acomoda alrededor. */
export function proposed(
  { blocks, sequence }: Pasted,
  recording: Pick<Recording, "parts" | "bars" | "partsSource">,
  chosen: ReadonlyMap<number, number | null>,
): (number | null)[] {
  const places = recording.parts.map(({ name }, index) => {
    const [from, to] = spanOf(recording, index);
    return { name, unnamed: isUnnamed(name), bars: to - from };
  });
  const pieces = blocks.map(({ label, lines, music }) => ({
    label,
    lines: music ? 0 : lines.length,
  }));
  return assign(places, pieces, {
    sequence,
    chosen,
    announced: recording.partsSource === "voice",
  });
}

/** Lo que tiene una parte. */
export function wordsOf(recording: Recording, part: number): Words {
  const [from, to] = spanOf(recording, part);
  return {
    lines: recording.lines
      .filter(({ bar }) => bar >= from && bar < to)
      .map(({ text, bar }) => ({ text, bar: bar - from })),
    chords: Array.from({ length: to - from }, (_, bar) => recording.chords[from + bar] ?? ""),
  };
}

/** Cambia lo que tiene una parte. */
function put(recording: Recording, part: number, { lines, chords }: Words): Recording {
  const [from, to] = spanOf(recording, part);
  const inside = (bar: number) => bar >= from && bar < to;
  return {
    ...recording,
    lines: [
      ...recording.lines.filter(({ bar }) => !inside(bar)),
      ...lines.map(({ text, bar }) => ({ text, bar: from + bar })),
    ].sort((one, other) => one.bar - other.bar),
    chords: Array.from({ length: recording.bars }, (_, bar) =>
      inside(bar) ? (chords[bar - from] ?? "") : (recording.chords[bar] ?? ""),
    ),
  };
}

/** Pone cada pedazo en su parte. Las que todavía no tenían nombre toman el del pedazo. */
export function withPasted(
  recording: Recording,
  { blocks }: Pasted,
  chosen: readonly (number | null)[],
): Recording {
  const names = new Map<number, string>();
  let next = recording;
  for (const [part, which] of chosen.entries()) {
    const block = which === null ? undefined : blocks[which];
    if (!block) continue;
    const [from, to] = spanOf(recording, part);
    next = put(next, part, fitted(block, to - from));
    if (block.label && isUnnamed(recording.parts[part]?.name ?? "")) names.set(part, block.label);
  }
  // Si a las otras se les puso nombre, por el lugar se sabe qué son las que quedaron sin letra.
  if (names.size > 0) {
    const long = (part: number) => {
      const [from, to] = spanOf(recording, part);
      return to - from;
    };
    const sung = chosen.flatMap((which, part) => (which === null ? [] : [long(part)]));
    const typical = sung.sort((one, other) => one - other)[sung.length >> 1] ?? 0;
    const last = chosen.length - 1;
    for (const [part, which] of chosen.entries()) {
      if (which !== null || !isUnnamed(recording.parts[part]?.name ?? "")) continue;
      if (part === 0) names.set(part, "Intro");
      else if (part === last) names.set(part, "Final");
      // Una larga puede ser una estrofa que no pegaron: esa la nombran ustedes.
      else if (long(part) <= typical / 2) names.set(part, "Interludio");
    }
  }
  return renamed(next, names);
}

/** Unos renglones cantados, con cada acorde arriba de su sílaba. */
export const onPaper = (lines: readonly string[], notation: Notation) =>
  sectionToPlain({
    lines: lines.map((line) => ({
      kind: "lyrics",
      segments: parseLyricLine(line).map(({ chord, text }) => ({
        chord: chord && spell(chord, notation),
        text,
      })),
    })),
  });

/** Los acordes de varios compases, separados con barras. */
export const inBars = (chords: readonly string[], notation: Notation) =>
  chords.map((bar) => bar.replace(/\S+/g, (chord) => spell(chord, notation)) || HOLD).join(" | ");

/** Lo de una parte, como se escribe en papel. */
export function written({ lines, chords }: Words, notation: Notation): string {
  if (lines.length > 0) {
    return onPaper(
      lines.map(({ text }) => text),
      notation,
    );
  }
  return chords.some(Boolean) ? inBars(chords, notation) : "";
}

/** Lee lo que escribieron en una sola parte. Un título adentro no abre otra. */
export const readPart = (text: string): Block =>
  blockOf(
    null,
    cleaned(text).rows.filter((row): row is string => !isTitle(row)),
  );

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/**
 * Escribe lo de una parte. Un coro que se repite igual cambia en todos lados: si no, un error habría que
 * arreglarlo tres veces. Si no cambia la cantidad de renglones, cada uno queda en su compás.
 */
export function rewritten(recording: Recording, part: number, text: string): Recording {
  const before = wordsOf(recording, part);
  const texts = ({ lines, chords }: Words) => [
    lines.map((line) => line.text),
    lines.length > 0 ? [] : chords.filter(Boolean),
  ];
  return recording.parts.reduce((now, { name }, index) => {
    const own = wordsOf(recording, index);
    const twin = name === recording.parts[part]?.name && same(texts(own), texts(before));
    if (index !== part && !twin) return now;
    const [from, to] = spanOf(recording, index);
    const next = fitted(readPart(text), to - from);
    const kept = next.lines.length === own.lines.length;
    const lines = next.lines.map((line, at) =>
      kept ? { ...line, bar: own.lines[at]?.bar ?? 0 } : line,
    );
    return put(now, index, { ...next, lines });
  }, recording);
}

/** Dónde empieza un renglón que se marcó escuchando: en el compás que tenga el comienzo más cerca. */
export function barOf(recording: Recording, part: number, seconds: number): number {
  const { tempo, first } = recording;
  const [from, to] = spanOf(recording, part);
  const here = barAt(tempo, seconds);
  const [now = [], next = []] = bars(tempo, here, 2);
  const nearer = seconds - (now[0] ?? 0) <= (next[0] ?? 0) - seconds ? here : here + 1;
  return Math.min(to - 1, Math.max(from, nearer - first)) - from;
}

/** Los renglones de una parte, en los compases que marcaron. Vale también para las iguales que vienen después. */
export function timed(recording: Recording, part: number, marks: readonly number[]): Recording {
  const before = wordsOf(recording, part);
  return recording.parts.reduce((now, _, index) => {
    const own = wordsOf(recording, index);
    const twin =
      index > part &&
      same(own.lines, before.lines) &&
      same(own.chords.length, before.chords.length);
    if (index !== part && !twin) return now;
    let last = 0;
    const lines = own.lines.map(({ text, bar }, at) => {
      last = Math.max(last, marks[at] ?? bar);
      return { text, bar: last };
    });
    return put(now, index, { lines, chords: own.chords });
  }, recording);
}

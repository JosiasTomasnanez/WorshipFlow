/** La letra y los acordes: cómo se leen de lo que pegan, y en qué compás va cada renglón. */

import { splitSectionHeaderLines } from "@libretracks/chartImport";
import {
  type ChartLine,
  parseLyricLine,
  parseSectionHeader,
  serializeLyricLine,
} from "@libretracks/chordChart";
import { isChord, isChordLineFiller } from "@libretracks/chordNotation";
import { splitPastedSong } from "@libretracks/pasteSong";
import { plainToSectionLines, sectionToPlain } from "@libretracks/plainChart";
import { assign } from "./assign";
import { type Notation, plain, spell } from "./chords";
import type { Line } from "./demo";
import { barAt, bars } from "./grid";
import { type Recording, renamed, spanOf } from "./recording";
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

/** En los cancioneros viejos los acordes van en mayúscula: «RE», «SIm», «FA#». */
const lowered = (word: string) =>
  word.replace(
    /(^|[/(])(DO|RE|MI|FA|SOL|LA|SI)/g,
    (_, before: string, note: string) => before + note[0] + note.slice(1).toLowerCase(),
  );

const isMusic = (word: string) => isChord(word) || isChordLineFiller(word);

/** Un renglón de acordes, como los entiende quien lo separa. Adelante puede tener el nombre de la parte. */
function tidyRow(row: string): string {
  const words = row.split(/(\s+|\|)/);
  const low = words.map(lowered);
  const at = low.findIndex(isChord);
  if (at < 0 || !low.slice(at).every((word) => !word.trim() || isMusic(word))) return row;
  const title = words.slice(0, at).join("");
  if (/[^|\s]/.test(title) && !parseSectionHeader(title.replace(/[|\s]+$/, ""))) return row;
  const next = [...words.slice(0, at), ...low.slice(at)].join("");
  // Entre barras nunca hay letra abajo. Si no, cada acorde tiene que seguir arriba de su sílaba.
  return next.includes("|") ? next.replace(/\s*\|\s*/g, " | ").trim() : next;
}

/** El mismo texto, con cada título en su renglón. */
const tidy = (text: string) =>
  splitSectionHeaderLines(text.replace(/\r\n?/g, "\n").split("\n").map(tidyRow).join("\n"), false);

const HOLD = "%";

/** «x2», con o sin paréntesis. */
const TIMES = /\(?\s*(?:x\s?(\d+)|(\d+)\s?x)\s*\)?/i;

const chordsIn = (row: string) => row.split(/\s+/).filter(isChord).map(inLetters);

/** Los acordes de un renglón, compás por compás si están marcados. Con «x2» se tocan dos veces. */
function musicOf(row: string): Music | null {
  const words = row.trim().split(/\s+/);
  if (!words.some(isChord) || !words.every(isMusic)) return null;
  const marked = words.includes("|");
  const [, before, after] = TIMES.exec(row) ?? [];
  const pieces = row.replace(TIMES, "").split("|");
  const once = marked
    ? pieces.filter((piece) => piece.trim()).map((piece) => chordsIn(piece).join(" "))
    : chordsIn(row);
  const times = Number(before ?? after ?? 1);
  return { bars: Array.from({ length: Math.max(1, times) }, () => once).flat(), marked };
}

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

const lineOf = (line: ChartLine): string[] =>
  line.kind === "lyrics"
    ? [
        serializeLyricLine(
          line.segments.map(({ chord, text }) => ({ chord: chord && inLetters(chord), text })),
        ).trim(),
      ].filter(Boolean)
    : [];

const isSung = (line: string) => plain(line).trim() !== "";

/** Un pedazo ya separado. Las barras se pierden al separarlo: se las busca en el texto de donde salió. */
function blockOf(label: string | null, lines: readonly ChartLine[], source: string): Block {
  const own = lines.flatMap(lineOf);
  if (own.some(isSung)) return { label, lines: own, music: null };
  const known = new Map(
    source.split("\n").map((row) => [chordsIn(row).join(" "), musicOf(row)] as const),
  );
  const rows = own.map((line) => {
    const chords = parseLyricLine(line).flatMap(({ chord }) => chord ?? []);
    return known.get(chords.join(" ")) ?? { bars: chords, marked: false };
  });
  return { label, lines: own, music: together(rows) };
}

/** «Coro (x2)» es «Coro». */
const bare = (label: string) => label.replace(TIMES, "").trim();

/** Lo que va en una parte que dura tantos compases. */
export const fitted = ({ lines, music }: Block, count: number): Words =>
  music ? { lines: [], chords: played(music, count) } : { lines: spread(lines, count), chords: [] };

/** Los pedazos de una letra pegada como venga, y en qué orden se cantan. */
export interface Pasted {
  blocks: readonly Block[];
  sequence: readonly number[];
}

export function readPasted(text: string): Pasted {
  const source = tidy(text);
  const all = splitPastedSong(source).map(({ label, lines }) =>
    blockOf(label && bare(label), lines, source),
  );
  // El coro puede venir escrito entero cada vez.
  const said = all.map(sayings);
  const blocks = all.filter((_, index) => said.indexOf(said[index] as string) === index);
  const own = said.map((one) => blocks.findIndex((block) => sayings(block) === one));
  return { blocks, sequence: inOrder(source, all).map((index) => own[index] as number) };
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

/**
 * Un título sin nada abajo repite lo que ya se escribió: «Coro» y nada más. Con «x2», dos veces.
 */
function inOrder(source: string, blocks: readonly Block[]): number[] {
  const all = blocks.map((_, index) => index);
  const titled = all.filter((index) => blocks[index]?.label);
  if (titled.length === 0) return all;
  const is = (title: string) => (index: number | undefined) =>
    index !== undefined &&
    title.localeCompare(blocks[index]?.label ?? "", "es", { sensitivity: "base" }) === 0;
  const order: number[] = [];
  let next = 0;
  for (const row of source.split("\n")) {
    const written = row.replace(/^[\s/|]+|[\s/|]+$/g, "");
    const title = parseSectionHeader(written);
    if (!title) continue;
    const same = is(bare(title.label));
    const own = titled[next];
    const which = same(own) ? own : titled.slice(0, next).findLast(same);
    if (which === undefined) continue;
    const [, before, after] = TIMES.exec(written) ?? [];
    const times = Math.min(MOST_TIMES, Math.max(1, Number(before ?? after ?? 1)));
    order.push(...Array<number>(times).fill(which));
    if (which === own) next++;
  }
  // Si algún título se leyó distinto, vale el orden en que están escritos.
  return next === titled.length ? order : titled;
}
const MOST_TIMES = 4;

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

/** Lo de una parte, como se escribe en papel. */
export function written({ lines, chords }: Words, notation: Notation): string {
  if (lines.length > 0) {
    return sectionToPlain({
      lines: lines.map(({ text }) => ({
        kind: "lyrics",
        segments: parseLyricLine(text).map(({ chord, text }) => ({
          chord: chord && spell(chord, notation),
          text,
        })),
      })),
    });
  }
  if (!chords.some(Boolean)) return "";
  return chords
    .map((bar) =>
      bar
        ? bar
            .split(" ")
            .map((chord) => spell(chord, notation))
            .join(" ")
        : HOLD,
    )
    .join(" | ");
}

/** Lee lo que escribieron en una parte que dura tantos compases. */
function understood(text: string, count: number): Words {
  const source = tidy(text);
  return fitted(blockOf(null, plainToSectionLines(source), source), count);
}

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
    const next = understood(text, to - from);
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

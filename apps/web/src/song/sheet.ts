/** Una hoja con letra y acordes: qué partes tiene la canción, y cómo se la vuelve a escribir. */

import { parseLyricLine, parseSectionHeader } from "@libretracks/chordChart";
import { kindOf, LONGEST_NAME } from "./arrangement";
import type { Notation } from "./chords";
import {
  type Block,
  inBars,
  isSung,
  musicOf,
  onlyChords,
  onPaper,
  readPart,
  readPasted,
  tidy,
} from "./lyrics";
import { type LaidPiece, type Meter, type Row, type Score, split } from "./score";

/** Lo que dice la hoja sobre la canción, además de la letra. */
export interface Mentioned {
  title?: string;
  credits?: string;
  /** Golpes por minuto, como lo marca el pie. */
  tempo?: number;
  meter?: Meter;
}

/** «Tono: Sol», «72 bpm», «Capo 2»: cosas que se anotan y no se cantan. */
const NOTED =
  /^(?:(?:tempo|bpm|tono|tonalidad|key|clave|capo|cejilla|cejuela|comp[aá]s|time|m[eé]trica|ritmo|afinaci[oó]n)\b|\d{2,3}\s*bpm\b)/i;
const BY =
  /^(?:autor(?:es|a)?|artistas?|int[eé]rpretes?|letra(?: y m[uú]sica)?|m[uú]sica|por|by)\s*:?\s+(?=\S)/i;
/** Entre el título y de quién es. */
const BETWEEN = /\s+[-–—|]\s+/;

const isTitle = (row: string) => parseSectionHeader(row.replace(/^[\s/|]+|[\s/|]+$/g, "")) !== null;
const hasChords = (row: string) => musicOf(row) !== null || /\[[A-G][^\]\s]*\]/.test(row);
const isWords = (row: string) => row.trim() !== "" && !isTitle(row) && musicOf(row) === null;

/** Separa lo que está escrito arriba de todo, que no es parte de la letra. */
function headed(rows: readonly string[]): { above: string[]; rest: string[] } {
  const start = rows.findIndex((row) => row.trim());
  if (start < 0) return { above: [], rest: [] };
  const at = rows.findIndex((row, index) => index > start && (!row.trim() || isTitle(row)));
  const end = at < 0 ? rows.length : at;
  const above = rows.slice(start, end);
  const rest = rows.slice(end);
  const said = above.filter((row) => !NOTED.test(row.trim()));
  const later = rest.filter(isWords);
  const untouched = !above.some((row) => hasChords(row) || isTitle(row));
  // Si es corto y lo que sigue es otra cosa, no se canta.
  const stands = rest.some((row) => hasChords(row) || isTitle(row)) || later.length > said.length;
  if (untouched && said.length <= MOST_ABOVE && stands) return { above, rest };
  // Pegado a la primera estrofa: es el único renglón que no tiene acordes arriba.
  const bare = rows.filter((row, index) => isWords(row) && !hasChords(row) && !over(rows, index));
  if (bare.length === 1 && bare[0] === rows[start] && hasChords(rows[start + 1] ?? "")) {
    return { above: rows.slice(start, start + 1), rest: rows.slice(start + 1) };
  }
  return { above: [], rest: rows.slice(start) };
}
const MOST_ABOVE = 3;
const over = (rows: readonly string[], index: number) => musicOf(rows[index - 1] ?? "") !== null;

export function mentioned(text: string): Mentioned {
  const found: Mentioned = {};
  const { above } = headed(tidy(text).split("\n"));
  const said = above.map((row) => row.trim()).filter((row) => row && !NOTED.test(row));
  const by = said.find((row) => BY.test(row));
  const [first = "", second] = said.filter((row) => row !== by);
  const [name, ...whose] = first.split(BETWEEN);
  const titled = /^\s*\{\s*(?:title|t)\s*:\s*([^}\n]+)\}/im.exec(text)?.[1]?.trim() ?? name;
  const credits =
    /^\s*\{\s*(?:artist|subtitle|st)\s*:\s*([^}\n]+)\}/im.exec(text)?.[1]?.trim() ??
    by?.replace(BY, "") ??
    (whose.join(" - ") || second);
  const [, after, before] =
    /\b(?:tempo|bpm)\b\s*[:=]?\s*(\d{2,3})\b|\b(\d{2,3})\s*bpm\b/i.exec(text) ?? [];
  const [, beats, unit] =
    /\b(?:comp[aá]s|time|m[eé]trica)\s*[:=]?\s*(4\/4|3\/4|6\/8)\b/i
      .exec(text)?.[1]
      ?.match(/(\d)\/(\d)/) ?? [];
  if (titled) found.title = titled;
  if (credits) found.credits = credits;
  if (after ?? before) found.tempo = Number(after ?? before);
  if (beats && unit) found.meter = { beatsPerBar: Number(beats), beatUnit: Number(unit) };
  return found;
}

/** Lo que se canta entre barras se repite: «//Santo//» son dos veces, y «///Santo///», tres. */
const OPENED = /^(\s*)(\/{1,4})\s*(?=[^\s/])/;
const ENDED = /\s*\/{1,4}\s*$/;
/** «Santo (x2)», «Santo (bis)». */
const AGAIN = /[\s,.;]*\(?\s*(?:x\s?([2-4])|([2-4])\s?x|bis)\s*\)?\s*$/i;

/** Los renglones que se repiten, escritos todas las veces. */
function unrolled(rows: readonly string[]): string[] {
  const all: string[] = [];
  let from = -1;
  let times = 1;
  const repeat = (start: number, times: number) => {
    const once = all.slice(start);
    for (let time = 1; time < times; time++) all.push(...once);
  };
  for (const [index, row] of rows.entries()) {
    if (!isWords(row)) {
      // Lo que quedó sin cerrar no se repite.
      if (!musicOf(row)) from = -1;
      all.push(row);
      continue;
    }
    const chords = over(rows, index) ? 1 : 0;
    let words = row;
    const [open, , slashes = ""] = OPENED.exec(row) ?? [];
    if (open && rows.slice(index).some((later) => isWords(later) && ENDED.test(later))) {
      from = all.length - chords;
      times = Math.max(2, slashes.length);
      words = row.slice(open.length);
      const above = all.at(-1) ?? "";
      // Los acordes siguen arriba de su sílaba.
      if (chords) all[all.length - 1] = above.replace(new RegExp(`^ {0,${open.length}}`), "");
    }
    const closed = from >= 0 && ENDED.test(words);
    const [mark, more, less] = AGAIN.exec(words) ?? [];
    all.push(closed ? words.replace(ENDED, "") : mark ? words.slice(0, -mark.length) : words);
    if (closed) {
      repeat(from, times);
      from = -1;
    } else if (mark) repeat(all.length - 1 - chords, Number(more ?? less ?? 2));
  }
  return all;
}

/**
 * Las estrofas sin título. Si ninguna dice que lo es, son las que quedaron sin nombre entre los coros; si no,
 * solo lo que esté antes del primer título: lo demás es de la parte en la que está.
 */
function verses(rows: readonly string[]): string[] {
  const titles = rows.filter(isTitle);
  if (titles.length === 0) return [...rows];
  const all = !titles.some((row) => kindOf(row) === "verse");
  let titled = false;
  return rows.flatMap((row, index) => {
    if (isTitle(row)) titled = true;
    const starts = row.trim() && !isTitle(row) && !(rows[index - 1] ?? "").trim();
    if (!starts || (titled && !all)) return [row];
    const end = rows.findIndex((later, at) => at > index && !later.trim());
    const own = rows.slice(index, end < 0 ? undefined : end);
    return own.some(isWords) ? ["Verso", row] : [row];
  });
}

function rowsOf({ rows }: Block): Row[] {
  return rows.map(({ text, music }) => {
    if (isSung(text) || !music) return { text, bars: music?.bars };
    // Con «x2» se tocan dos veces, y el texto las trae una sola.
    const all = music.bars.flatMap(split);
    return { text: onlyChords(all), bars: music.marked ? music.bars : undefined };
  });
}

/** Las partes de una letra pegada como venga, en el orden en que se tocan. */
export function composed(text: string): Pick<Score, "pieces" | "order"> {
  const { rest } = headed(tidy(text).split("\n"));
  const { blocks, sequence } = readPasted(verses(unrolled(rest)).join("\n"));
  const used = [...new Set(sequence)];
  const labels = used.map((block) => blocks[block]?.label?.slice(0, LONGEST_NAME) ?? null);
  const untitled = labels.every((label) => label === null);
  const names = distinct(
    labels.map((label, index) => {
      if (label) return label;
      const again = sequence.filter((block) => block === used[index]).length > 1;
      // Sin títulos, lo que se repite es el coro.
      return untitled && again ? "Coro" : "Verso";
    }),
    untitled,
  );
  const pieces = used.map((block, index) => ({
    name: names[index] as string,
    rows: rowsOf(blocks[block] as Block),
  }));
  return { pieces, order: sequence.map((block) => ({ piece: used.indexOf(block) })) };
}

/** Dos partes distintas que se llaman igual van numeradas. */
function distinct(names: readonly string[], untitled: boolean): string[] {
  const counts = new Map<string, number>();
  const same = (name: string) => names.filter((other) => other === name).length;
  return names.map((name) => {
    if (same(name) === 1 && !(untitled && name === "Verso")) return name;
    const count = (counts.get(name) ?? 0) + 1;
    counts.set(name, count);
    return `${name} ${count}`.slice(0, LONGEST_NAME);
  });
}

/** Una parte como se escribe en papel. Donde nadie canta, los compases van separados con barras. */
export function pieceText({ rows }: Pick<LaidPiece, "rows">, notation: Notation): string {
  const pages: string[] = [];
  let sung: string[] = [];
  const turn = () => {
    if (sung.length > 0) pages.push(onPaper(sung, notation));
    sung = [];
  };
  for (const { text, bars } of rows) {
    if (isSung(text)) sung.push(text);
    else {
      turn();
      pages.push(`| ${inBars(bars, notation)} |`);
    }
  }
  turn();
  return pages.join("\n");
}

const chordsOf = ({ text }: Row) => `${parseLyricLine(text).flatMap(({ chord }) => chord ?? [])}`;

/** Lee una parte corregida como texto. Los renglones que dicen lo mismo conservan sus compases. */
export function reread(rows: readonly Row[], text: string): Row[] {
  const left = [...rows];
  return rowsOf(readPart(text)).map((row) => {
    if (row.bars) return row;
    const same = left.findIndex((own) => own.text === row.text);
    const like = same >= 0 ? same : left.findIndex((own) => chordsOf(own) === chordsOf(row));
    if (like < 0) return row;
    const [own] = left.splice(like, 1);
    return { text: row.text, bars: own?.bars };
  });
}

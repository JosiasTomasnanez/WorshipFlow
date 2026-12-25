/** Canciones sin pistas: de la letra con los acordes sale lo que toca la banda. */

import { parseLyricLine, serializeLyricLine } from "@libretracks/chordChart";
import entrances from "../../../../crates/wf-band/entrances.json";
import type { BandScore, BandTrack } from "../audio/media-host";
import { kindOf } from "./arrangement";
import { plain } from "./chords";
import type { Line, SectionKind } from "./demo";
import { inThrees } from "./grid";
import { distance, isMinor, keysOf, raisedChords, raisedLine, tonic, usualName } from "./key";
import { chordFrom, isSung, onlyChords } from "./lyrics";

export type Style = BandScore["style"];
export type Strength = 1 | 2 | 3 | 4;

/** Un renglón de una parte. */
export interface Row {
  /** Con los acordes entre corchetes. Si nadie canta, son solo los acordes. */
  text: string;
  /** Qué suena en cada compás, si lo acomodaron a mano o venía marcado. Si no, sale del texto. */
  bars?: readonly string[] | undefined;
}

/** Una parte de la canción. Se escribe una vez, aunque se toque varias. */
export interface Piece {
  name: string;
  rows: readonly Row[];
  /** Cuántos compases dura cada renglón, si lo eligieron. */
  each?: number | undefined;
}

/** Una de las veces que se toca una parte. */
export interface Turn {
  piece: number;
  /** Con cuánta fuerza, si la eligieron. */
  strength?: Strength | undefined;
}

export interface Score {
  /** Negras por minuto, aunque el compás se cuente en corcheas. */
  bpm: number;
  beatsPerBar: number;
  beatUnit: number;
  style: Style;
  /** Quiénes tocan. */
  band: readonly BandTrack[];
  /** Cuántos compases dura cada renglón que se canta, si lo eligieron para toda la canción. */
  each?: number | undefined;
  pieces: readonly Piece[];
  order: readonly Turn[];
}

/** Un renglón con todo resuelto. En un compás, `""` es que sigue el acorde de antes. */
export interface LaidRow {
  text: string;
  bars: readonly string[];
}

export interface LaidPiece {
  name: string;
  rows: readonly LaidRow[];
  bars: number;
  /** De qué parte tomó los acordes, si no traía. */
  from: number | null;
  /** No se sabe con qué acordes va. */
  silent: boolean;
}

/** Cuántos acordes entran en un compás, y cuántos tiempos dura cada uno. */
const SHARES: Record<string, readonly (readonly number[])[]> = {
  "4/4": [[4], [2, 2], [2, 1, 1], [1, 1, 1, 1]],
  "3/4": [[3], [2, 1], [1, 1, 1]],
  "6/8": [[6], [3, 3], [2, 2, 2]],
};
export type Meter = Pick<Score, "beatsPerBar" | "beatUnit">;
const sharesOf = ({ beatsPerBar, beatUnit }: Meter) =>
  SHARES[`${beatsPerBar}/${beatUnit}`] ?? [[beatsPerBar]];
export const mostChords = (meter: Meter) => sharesOf(meter).length;

export const secondsPerBar = ({ bpm, beatsPerBar, beatUnit }: Meter & Pick<Score, "bpm">) =>
  (240 * beatsPerBar) / (bpm * beatUnit);

/** Los que suenan en un compás, uno por uno. */
export const split = (bar: string) => bar.split(/\s+/).filter(Boolean);
const chordsOf = (text: string) => parseLyricLine(text).flatMap(({ chord }) => chord ?? []);
const letters = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "").length;

/** Lo que se tarda en cantar un renglón, en segundos, y en cuántos compases se lo puede acomodar. */
const BREATH = 6.5;
const SHORTEST = 2;
const LONGEST_ROW = 8;

/** Un acorde y cuánta letra lleva encima. */
interface Weighed {
  name: string;
  letters: number;
}

function weighed(text: string): Weighed[] {
  const all = parseLyricLine(text).flatMap(({ chord, text }) =>
    chord ? { name: chord, letters: Math.max(1, letters(text)) } : [],
  );
  const last = all.at(-1);
  // Al final del renglón se respira: el último acorde dura más que su letra.
  if (last) last.letters += all.reduce((sum, { letters }) => sum + letters, 0) / 4;
  return all;
}

/** Los acordes en tantos compases, por mitades, que es como se arma una frase. */
function halved(chords: readonly Weighed[], bars: number): string[] {
  if (bars === 1) return [chords.map(({ name }) => name).join(" ")];
  if (chords.length <= 1) {
    return Array.from({ length: bars }, (_, bar) => (bar === 0 ? (chords[0]?.name ?? "") : ""));
  }
  const weight = (some: readonly Weighed[]) => some.reduce((sum, { letters }) => sum + letters, 0);
  const uneven = (at: number) => Math.abs(weight(chords.slice(0, at)) - weight(chords.slice(at)));
  const [before, after] = [Math.floor(chords.length / 2), Math.ceil(chords.length / 2)];
  // Si no se pueden repartir parejo, la letra dice de qué lado va el que sobra.
  const at = uneven(before) < uneven(after) ? before : after;
  return [chords.slice(0, at), chords.slice(at)].flatMap((half) => halved(half, bars / 2));
}

const middle = (numbers: readonly number[]) =>
  numbers.toSorted((one, other) => one - other)[Math.floor(numbers.length / 2)] ?? 0;

/** Los largos que se pueden elegir para un renglón. */
export const LENGTHS = [1, 2, 4, 8] as const;

/** Cuántos compases dura un renglón cualquiera de esta canción, si nadie dice otra cosa. */
export function usualLength(score: Meter & Pick<Score, "bpm" | "pieces">): number {
  const exact = Math.log2(BREATH / secondsPerBar(score));
  const usual = Math.min(LONGEST_ROW, Math.max(SHORTEST, 2 ** Math.round(exact)));
  const counts = score.pieces
    .flatMap(({ rows }) => rows)
    .filter(({ text }) => isSung(text))
    .map(({ text }) => chordsOf(text).length)
    .filter((count) => count > 0);
  return middle(counts) > 2 * usual ? Math.min(LONGEST_ROW, usual * 2) : usual;
}

/** Si en lo que se canta los acordes van de a dos por compás, en lo que no se canta también. */
function pairsUp(score: Meter & Pick<Score, "pieces">, usual: number): boolean {
  const counts = score.pieces
    .flatMap(({ rows }) => rows)
    .filter(({ text }) => isSung(text))
    .map(({ text }) => chordsOf(text).length)
    .filter((count) => count > 1);
  return counts.length > 0 && middle(counts) >= 2 * usual;
}

/** `each` es lo que eligieron, y `usual` lo que se supone. */
function barsOf(row: Row, usual: number, pairs: boolean, most: number, each?: number): string[] {
  if (row.bars) return [...row.bars];
  const chords = weighed(row.text);
  if (each || isSung(row.text)) {
    let bars = each ?? usual;
    // Más de dos por compás es raro: si nadie dijo otra cosa, el renglón dura más.
    const room = each ? most : 2;
    while (chords.length > bars * room) bars *= 2;
    return halved(chords, bars);
  }
  const names = chords.map(({ name }) => name);
  if (!pairs) return names;
  return names.flatMap((name, at) =>
    at % 2 === 0 ? [name + (names[at + 1] ? ` ${names[at + 1]}` : "")] : [],
  );
}

/** Los mismos acordes sobre otra letra, más o menos a la misma altura y siempre donde empieza una palabra. */
export function carried(chords: readonly string[], from: string, text: string): string {
  const all = Math.max(1, letters(plain(from)));
  let sung = 0;
  const places = parseLyricLine(from).flatMap(({ chord, text }) => {
    const place = chord ? [sung / all] : [];
    sung += letters(text);
    return place;
  });
  return placed(
    text,
    chords.map((name, index) => ({ name, at: places[index] ?? index / chords.length })),
  );
}

/** Pone cada acorde donde empieza la palabra que le queda más cerca. `at` va de 0 a 1 a lo largo del renglón. */
function placed(text: string, chords: readonly { name: string; at: number }[]): string {
  const words = text.match(/\s*\S+/g) ?? [];
  const all = Math.max(1, letters(text));
  let sung = 0;
  const starts = words.map((word) => {
    const start = sung / all;
    sung += letters(word);
    return start;
  });
  const over: string[] = words.map(() => "");
  const left: string[] = [];
  let next = 0;
  for (const { name, at } of chords) {
    if (next >= words.length) {
      left.push(`[${name}]`);
      continue;
    }
    let nearest = next;
    for (let word = next; word < words.length; word++) {
      const away = (word: number) => Math.abs((starts[word] as number) - at);
      if (away(word) < away(nearest)) nearest = word;
    }
    over[nearest] = `[${name}]`;
    next = nearest + 1;
  }
  const line = words.map((word, index) => word.replace(/^\s*/, `$&${over[index]}`)).join("");
  // El espacio del final separa a esta palabra de la que sigue.
  return [line, ...left].filter(Boolean).join(" ") + (/\s*$/.exec(text)?.[0] ?? "");
}

/** Lo que suena en cada compás de cada parte. A la que no trae acordes le tocan los de una como ella. */
export function laidOut(score: Omit<Score, "style" | "band" | "order">): LaidPiece[] {
  const usual = usualLength(score);
  const pairs = pairsUp(score, score.each ?? usual);
  const most = mostChords(score);
  const own = score.pieces.map((piece) =>
    piece.rows.map((row) => {
      const each = piece.each ?? (isSung(row.text) ? score.each : undefined);
      return { text: row.text, bars: barsOf(row, usual, pairs, most, each) };
    }),
  );
  const knows = own.map((rows) => rows.some(({ bars }) => bars.some(Boolean)));
  return score.pieces.map(({ name }, index) => {
    const from = knows[index] ? null : lender(score.pieces, knows, index);
    const rows = from === null ? own[index] : borrowed(own[index], own[from]);
    return {
      name,
      rows: rows ?? [],
      bars: (rows ?? []).reduce((sum, { bars }) => sum + bars.length, 0),
      from,
      silent: !knows[index] && from === null,
    };
  });
}

/** De quién toma los acordes una parte que no los trae: la más cercana de su clase, y mejor si ya pasó. */
function lender(pieces: readonly Piece[], knows: readonly boolean[], index: number): number | null {
  const kind = kindOf(pieces[index]?.name ?? "");
  const like = pieces.flatMap(({ name }, other) =>
    knows[other] && kindOf(name) === kind ? other : [],
  );
  return like.findLast((other) => other < index) ?? like[0] ?? null;
}

function borrowed(own: readonly LaidRow[] = [], other: readonly LaidRow[] = []): LaidRow[] {
  const sung = other.filter(({ text }) => isSung(text));
  const from = sung.length > 0 ? sung : other;
  return own.map((row, index) => {
    const like = from[index % from.length];
    if (!like) return row;
    return { text: carried(like.bars.flatMap(split), like.text, row.text), bars: like.bars };
  });
}

/** Por compás y por estilo, desde qué fuerza toca cada músico. El que no figura toca siempre. */
const ENTRANCES: Partial<
  Record<string, Partial<Record<Style, Partial<Record<BandTrack, number>>>>>
> = entrances;

type Played = Meter & Pick<Score, "style" | "band">;

/** Quiénes de los elegidos tocan con esa fuerza: en lo más suave casi nunca van todos. */
export function playersAt(score: Played, strength: Strength): BandTrack[] {
  const { beatsPerBar, beatUnit, style, band } = score;
  const late = ENTRANCES[`${beatsPerBar}/${beatUnit}`]?.[style];
  return band.filter((who) => strength >= (late?.[who] ?? 1));
}

/**
 * Con cuánta fuerza se toca cada vez. Lo que nadie eligió va creciendo, como en cualquier canción, y nunca es
 * tan suave que no toque nadie.
 */
export function strengthsOf(score: Played & Pick<Score, "order" | "pieces">): Strength[] {
  const { order, pieces, style, band } = score;
  const times = new Map<string, number>();
  const calm = style === "calm" ? 0 : 1;
  const usual = (kind: SectionKind, time: number) => {
    switch (kind) {
      case "intro":
        return 1 + calm;
      case "verse":
        return time === 0 ? 1 + calm : 2 + calm;
      case "prechorus":
        return 2 + calm;
      case "chorus":
        return time === 0 ? 3 : 4;
      case "ending":
        return 2;
      default:
        return 3;
    }
  };
  return order.map(({ piece, strength }) => {
    const kind = kindOf(pieces[piece]?.name ?? "");
    const time = times.get(kind) ?? 0;
    times.set(kind, time + 1);
    if (strength) return strength;
    let own = usual(kind, time) as Strength;
    while (band.length > 0 && own < 4 && playersAt(score, own).length === 0) own++;
    return own as Strength;
  });
}

/** Qué tan de acuerdo está cada acorde con un tono, según a cuántos semitonos queda de él. */
const IN_MAJOR: Record<string, number> = {
  "0": 1,
  "2m": 0.8,
  "4m": 0.7,
  "5": 0.9,
  "7": 0.95,
  "9m": 0.8,
  "10": 0.3,
  "2": 0.2,
  "5m": 0.2,
};
const IN_MINOR: Record<string, number> = {
  "0m": 0.93,
  "3": 0.74,
  "5m": 0.84,
  "7m": 0.65,
  "7": 0.8,
  "8": 0.84,
  "10": 0.84,
};
/** Lo que pesa que las partes empiecen en ese acorde, y que la canción termine en él. */
const OPENS = 0.05;
const CLOSES = 0.05;

/** El tono, según los acordes de cada parte y cuánto dura cada uno. Vacío si no hay ninguno. */
export function keyOf(parts: readonly (readonly (readonly [string, number])[])[]): string {
  const known = parts.flat().filter(([name]) => tonic(name) !== null);
  const all = known.reduce((sum, [, beats]) => sum + beats, 0);
  const openings = parts.map(([first]) => first?.[0] ?? "");
  const closing = known.at(-1)?.[0] ?? "";
  let best = { key: "", points: 0 };
  for (const minor of [false, true]) {
    for (const key of keysOf(minor)) {
      const own = tonic(key) as number;
      const degree = (name: string) =>
        `${((tonic(name) as number) - own + 12) % 12}${/^[A-G][#b]?m(?!aj)/.test(name) ? "m" : ""}`;
      const fits = minor ? IN_MINOR : IN_MAJOR;
      const home = minor ? "0m" : "0";
      const opens = openings.filter((name) => degree(name) === home).length / openings.length;
      const points =
        known.reduce((sum, [name, beats]) => sum + beats * (fits[degree(name)] ?? 0), 0) +
        all * (OPENS * opens + (degree(closing) === home ? CLOSES : 0));
      if (points > best.points) best = { key, points };
    }
  }
  return best.key;
}

/** Los acordes de una parte con lo que dura cada uno. El que sigue igual no se vuelve a tocar. */
function spelled(piece: LaidPiece, meter: Meter, before: string): [string, number][] {
  const shares = sharesOf(meter);
  const chords: [string, number][] = [];
  const add = (name: string, beats: number) => {
    const last = chords.at(-1);
    if (last && last[0] === name) last[1] += beats;
    else chords.push([name, beats]);
  };
  for (const bar of piece.rows.flatMap(({ bars }) => bars)) {
    const names = split(bar).slice(0, shares.length);
    const lengths = shares[names.length - 1];
    if (!lengths) add(chords.at(-1)?.[0] ?? before, meter.beatsPerBar);
    else for (const [index, name] of names.entries()) add(name, lengths[index] as number);
  }
  return chords;
}

/** Lo que no es un acorde es que nadie toca. */
const NOBODY = "-";

/** Lo que tiene que tocar la banda, parte por parte. */
export function toBand(score: Score): BandScore {
  const pieces = laidOut(score);
  const strengths = strengthsOf(score);
  let before = NOBODY;
  const parts = score.order.flatMap(({ piece }, index) => {
    const own = pieces[piece];
    if (!own || own.bars === 0) return [];
    const chords = spelled(own, score, before);
    before = chords.at(-1)?.[0] ?? before;
    return { strength: strengths[index] as Strength, chords };
  });
  const { bpm, beatsPerBar, beatUnit, style } = score;
  return { bpm, beatsPerBar, beatUnit, style, parts };
}

export const keyIn = (score: Score) => keyOf(toBand(score).parts.map(({ chords }) => chords));

/** Lo que dura cada vuelta, en compases, y toda la canción en segundos. */
export function lengthOf(score: Score) {
  const pieces = laidOut(score);
  const bars = score.order.map(({ piece }) => pieces[piece]?.bars ?? 0);
  const all = bars.reduce((sum, count) => sum + count, 0);
  return { bars, all, seconds: all * secondsPerBar(score) };
}

/** Lo que se muestra al tocar una parte: la letra, o los acordes de cada compás si nadie canta. */
export function wordsIn({ rows }: LaidPiece): { lines: Line[]; chords: string[] } {
  if (!rows.some(({ text }) => isSung(text))) {
    return { lines: [], chords: rows.flatMap(({ bars }) => bars) };
  }
  let bar = 0;
  const lines = rows.map(({ text, bars }) => {
    const line = { text, bar };
    bar += bars.length;
    return line;
  });
  return { lines, chords: [] };
}

/** De golpes con el pie a negras por minuto. En 6/8 cada golpe son tres corcheas. */
export const quarters = (tempo: number, meter: Meter) => (inThrees(meter) ? tempo * 1.5 : tempo);

/** Lo más que puede durar una canción, en segundos, y cuántas veces se puede entrar a una parte. */
const LONGEST_SONG = 15 * 60;
export const MOST_TURNS = 40;

/** Por qué todavía no se la puede armar. Vacío si ya se puede. */
export function missing(score: Score): string {
  const pieces = laidOut(score);
  const { all, seconds } = lengthOf(score);
  const silent = new Set(
    score.order.flatMap(({ piece }) => (pieces[piece]?.silent ? pieces[piece].name : [])),
  );
  if (silent.size > 0) return `Faltan los acordes de ${[...silent].join(", ")}.`;
  if (all === 0) return "Agregá una parte para empezar.";
  if (score.band.length === 0) return "Elegí quién toca.";
  if (score.order.length > MOST_TURNS) return "Tiene demasiadas partes: sacá alguna.";
  if (seconds > LONGEST_SONG) return "Dura más de un cuarto de hora. Fijate el tempo.";
  return "";
}

/** La misma canción en otro tono. */
export function transposed(score: Score, key: string): Score {
  const semitones = distance(keyIn(score), key);
  const raise = (chords: string) => raisedChords(chords, semitones, key);
  return {
    ...score,
    pieces: score.pieces.map((piece) => ({
      ...piece,
      rows: piece.rows.map(({ text, bars }) => ({
        text: raisedLine(text, semitones, key),
        bars: bars?.map(raise),
      })),
    })),
  };
}

const FAMILY = { major: "C G Am F Dm Em Bb G/B", minor: "Am F C G Dm Em E G/B" };

/** Los acordes que conviene tener a mano: los que ya usa y los de su tono. */
export function handy(score: Score, most: number): string[] {
  const times = new Map<string, number>();
  for (const { rows } of laidOut(score)) {
    for (const name of rows.flatMap(({ bars }) => bars).flatMap(split)) {
      times.set(name, (times.get(name) ?? 0) + 1);
    }
  }
  const used = [...times].sort(([, one], [, other]) => other - one).map(([name]) => name);
  const key = usualName(keyIn(score)) || "C";
  const minor = isMinor(key);
  const own = raisedChords(
    FAMILY[minor ? "minor" : "major"],
    distance(minor ? "Am" : "C", key),
    key,
  );
  return [...new Set([...used, ...own.split(" ")])].slice(0, most);
}

/** Con qué termina una canción que no trae un final escrito: un acorde que queda sonando. */
export function closed(score: Score): Score {
  const last = score.pieces[score.order.at(-1)?.piece ?? -1];
  const key = keyIn(score);
  if (!last || !key || kindOf(last.name) === "ending") return score;
  const ending = { name: "Final", rows: [{ text: `[${key}]`, bars: [key] }] };
  return {
    ...score,
    pieces: [...score.pieces, ending],
    order: [...score.order, { piece: score.pieces.length }],
  };
}

/** Los acordes que entran en un compás, como los hayan escrito. Lo que no se entiende es `null`. */
export function readBar(text: string, meter: Meter): string | null {
  const names = text
    .replaceAll("|", " ")
    .split(/[\s,]+/)
    .filter((word) => word && word !== "%")
    .map(chordFrom);
  return names.length <= mostChords(meter) && !names.includes(null) ? names.join(" ") : null;
}

/** El mismo renglón con otros acordes en un compás. Los que están escritos sobre la letra también cambian. */
export function withBar(row: LaidRow, bar: number, chords: string): Row {
  const bars = row.bars.map((own, index) => (index === bar ? chords : own));
  return { text: rechorded(row, bar, split(chords)), bars };
}

/** El mismo renglón con un compás más al final, que sigue como venía, o con uno menos. */
export const longer = (row: LaidRow): Row => ({ text: row.text, bars: [...row.bars, ""] });
export function shorter(row: LaidRow): Row {
  const last = row.bars.length - 1;
  return { text: rechorded(row, last, []), bars: row.bars.slice(0, last) };
}

function rechorded(row: LaidRow, bar: number, names: readonly string[]): string {
  const lists = row.bars.map(split);
  if (!isSung(row.text)) {
    return onlyChords(lists.flatMap((own, index) => (index === bar ? names : own)));
  }
  const first = lists.slice(0, bar).flat().length;
  const was = lists[bar]?.length ?? 0;
  const segments = parseLyricLine(row.text);
  const [opening] = segments;
  // Lo que se canta antes del primer acorde también cuenta como un pedazo.
  const pieces = opening?.chord === null ? segments : [{ chord: null, text: "" }, ...segments];
  const at = (chord: number) => chord + 1;
  const kept = Math.min(was, names.length);
  const next = pieces.map((piece, index) =>
    index >= at(first) && index < at(first + kept)
      ? { ...piece, chord: names[index - at(first)] as string }
      : piece,
  );
  if (names.length < was) {
    const gone = next.splice(at(first + kept), was - kept);
    const before = next[at(first + kept) - 1];
    if (before) before.text += gone.map(({ text }) => text).join("");
  }
  if (names.length > was) {
    const host = next[at(first + kept) - 1];
    if (host) {
      const extra = names.slice(kept);
      // Si antes no había nada, el primero va donde empieza la letra.
      const from = host.chord === null ? 0 : 1;
      const line = placed(
        host.text,
        extra.map((name, index) => ({ name, at: (index + from) / (extra.length + from) })),
      );
      next.splice(at(first + kept) - 1, 1, ...joined(host.chord, line));
    }
  }
  return serializeLyricLine(next.filter(({ chord, text }) => chord || text));
}

/** Los pedazos de una letra a la que se le agregaron acordes, el primero con el que ya tenía. */
function joined(chord: string | null, line: string) {
  const segments = parseLyricLine(line);
  const [first] = segments;
  if (first?.chord === null) return [{ ...first, chord }, ...segments.slice(1)];
  return [{ chord, text: "" }, ...segments];
}

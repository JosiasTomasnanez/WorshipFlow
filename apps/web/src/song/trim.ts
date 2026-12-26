import type { Part } from "./arrangement";
import { piecesOf } from "./arrangements";
import { barAt, bars, EARLY, LATE, trim } from "./grid";
import {
  drawing,
  type Ends,
  type Outlines,
  playedSpan,
  type Recording,
  reordered,
  spanOf,
} from "./recording";

/** De qué compás a cuál, sin contar el último. Se cuentan como en `bars`, y no desde el primero que se toca. */
export interface Bounds {
  from: number;
  to: number;
}

/** Lo que se toca ahora. */
export const boundsOf = ({ first, bars }: Pick<Recording, "first" | "bars">): Bounds => ({
  from: first,
  to: first + bars,
});

/** Donde entra y donde termina la banda: lo que se toca si nadie elige otra cosa. */
export function foundBounds({ tempo, sound }: Pick<Recording, "tempo" | "sound">): Bounds {
  return boundsOf(trim(tempo, sound.start, sound.end));
}

/** Todo lo que hay en los archivos, también lo que no se toca. */
export function reach(recording: Recording): Bounds {
  const { tempo, sound } = recording;
  const [now, found] = [boundsOf(recording), foundBounds(recording)];
  return {
    from: Math.min(now.from, found.from, barAt(tempo, EARLY)),
    to: Math.max(now.to, found.to, barAt(tempo, sound.fades - LATE) + 1),
  };
}

/** Lo que cambia al recortarla. */
type Trimmed = Pick<
  Recording,
  "first" | "bars" | "pickup" | "ends" | "parts" | "order" | "others" | "lines" | "chords" | "wave"
>;

/**
 * Desde otro compás, o hasta otro. En la música nada cambia de lugar: lo que queda afuera se va, y si ahora
 * hay más, la primera y la última parte llegan hasta las puntas.
 */
export function trimmed(
  recording: Recording,
  { from, to }: Bounds,
  slowly: boolean,
  outlines: Outlines,
): Trimmed {
  const { tempo, tracks, sound, parts, lines, chords } = recording;
  const found = foundBounds(recording);
  const time = (bar: number) => bars(tempo, bar, 1)[0]?.[0];
  const ends: Ends = {
    // Donde la app lo había encontrado no hace falta guardarlo, y vuelve con el envión de la banda.
    start: from === found.from ? undefined : time(from),
    end: to === found.to ? undefined : time(to),
    slowly,
  };
  const span = playedSpan(tempo, sound, ends);
  const moved = (bar: number) => bar + recording.first - span.first;
  const kept = parts.flatMap((part, index) => {
    const start = index === 0 ? 0 : Math.max(0, moved(part.bar));
    const next = parts[index + 1];
    const end = next ? Math.min(span.bars, moved(next.bar)) : span.bars;
    return start < end ? [{ ...part, bar: start }] : [];
  });
  const pieces = piecesOf([...parts.map(({ bar }) => bar), recording.bars].map(moved), [
    ...kept.map(({ bar }) => bar),
    span.bars,
  ]);
  return {
    ...span,
    ends,
    parts: kept,
    ...reordered(recording, pieces, kept.length),
    lines: lines
      .map((line) => ({ ...line, bar: moved(line.bar) }))
      .filter(({ bar }) => bar >= 0 && bar < span.bars),
    chords: Array.from({ length: span.bars }, (_, bar) => chords[bar - moved(0)] ?? ""),
    wave: drawing(tracks, outlines, tempo, span),
  };
}

/** Las partes que se van al recortarla así. */
export const leftOut = (recording: Recording, { from, to }: Bounds): readonly Part[] =>
  recording.parts.filter((_, part) => {
    const [start, end] = spanOf(recording, part);
    return end + recording.first <= from || start + recording.first >= to;
  });

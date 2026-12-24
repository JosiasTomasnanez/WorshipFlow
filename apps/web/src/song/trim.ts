import type { Item, Part } from "./arrangement";
import { barAt, bars, EARLY, LATE, trim } from "./grid";
import { drawing, type Ends, type Outlines, playedSpan, type Recording, spanOf } from "./recording";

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
  "first" | "bars" | "pickup" | "ends" | "parts" | "order" | "lines" | "chords" | "wave"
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
  const { tempo, tracks, sound, parts, order, lines, chords } = recording;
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
    return start < end ? [{ index, part: { ...part, bar: start } }] : [];
  });
  return {
    ...span,
    ends,
    parts: kept.map(({ part }) => part),
    order: order && reordered(order, new Map(kept.map(({ index }, place) => [index, place]))),
    lines: lines
      .map((line) => ({ ...line, bar: moved(line.bar) }))
      .filter(({ bar }) => bar >= 0 && bar < span.bars),
    chords: Array.from({ length: span.bars }, (_, bar) => chords[bar - moved(0)] ?? ""),
    wave: drawing(tracks, outlines, tempo, span),
  };
}

/** El mismo orden sin las partes que se fueron, o ninguno si ya no dice nada. */
function reordered(
  order: readonly Item[],
  places: ReadonlyMap<number, number>,
): readonly Item[] | null {
  const left = order.flatMap((item): Item | [] =>
    typeof item === "number" ? (places.get(item) ?? []) : item,
  );
  const plain = left.length === places.size && left.every((item, place) => item === place);
  return plain || !left.some((item) => typeof item === "number") ? null : left;
}

/** Las partes que se van al recortarla así. */
export const leftOut = (recording: Recording, { from, to }: Bounds): readonly Part[] =>
  recording.parts.filter((_, part) => {
    const [start, end] = spanOf(recording, part);
    return end + recording.first <= from || start + recording.first >= to;
  });

import type { Timeline } from "../audio/protocol";
import type { Section, Song } from "../song/demo";

/**
 * El motor cuenta cuadros enteros, y los golpes de muchos tempos caen entre dos. Sin este margen, justo
 * al empezar una parte parecería que todavía es la anterior.
 */
export const MARGIN = 0.5;

interface Marks {
  /** Cuadro de cada golpe, y qué lugar tiene en su compás. */
  beats: readonly number[];
  places: readonly number[];
  /** Cuadro donde empieza cada compás. */
  bars: readonly number[];
}

/** La pantalla pregunta en cada cuadro: las listas se arman una vez por canción. */
const known = new WeakMap<Timeline, Marks>();

function marks({ timeline }: Song): Marks {
  const found = known.get(timeline);
  if (found) return found;
  let place = -1;
  const all = {
    beats: timeline.beats.map(({ frame }) => frame),
    places: timeline.beats.map(({ downbeat }) => {
      place = downbeat ? 0 : place + 1;
      return place;
    }),
    bars: timeline.beats.filter(({ downbeat }) => downbeat).map(({ frame }) => frame),
  };
  known.set(timeline, all);
  return all;
}

/** Cuántas marcas ya pasaron. */
function passed(frames: readonly number[], frame: number): number {
  let [low, high] = [0, frames.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((frames[middle] as number) <= frame + MARGIN) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Cuántos cuadros dura un golpe por ahí. El tempo puede cambiar a mitad de la canción. */
export function beatFrames(song: Song, frame: number): number {
  const { beats } = marks(song);
  const at = Math.min(beats.length - 2, Math.max(0, passed(beats, frame) - 1));
  const length = (beats[at + 1] as number) - (beats[at] as number);
  return length > 0 ? length : (song.timeline.sampleRate * 60) / song.tempo;
}

/** Dónde empezó el golpe en el que se está. El pulso sigue igual antes del primero y después del último. */
export function beatStart(song: Song, frame: number): number {
  const { beats } = marks(song);
  const at = Math.min(beats.length - 1, Math.max(0, passed(beats, frame) - 1));
  const start = beats[at] ?? 0;
  const length = beatFrames(song, start);
  return start + Math.floor((frame + MARGIN - start) / length) * length;
}

/** En qué golpe del compás se está, contando desde 0. Después del último marcado el pulso sigue. */
export function beatAt(song: Song, frame: number): number {
  const { beats, places } = marks(song);
  const at = passed(beats, frame) - 1;
  if (at < 0) return -1;
  const extra = at < beats.length - 1 ? 0 : frame + MARGIN - (beats[at] as number);
  const place = (places[at] as number) + Math.floor(extra / beatFrames(song, frame));
  return extra > 0 ? place % song.beatsPerBar : place;
}

/** Qué compás de su parte es, contando desde 0. */
export function barAt(song: Song, section: Section, frame: number): number {
  const { bars } = marks(song);
  const bar = passed(bars, frame) - passed(bars, section.start);
  return Math.min(section.bars - 1, Math.max(0, bar));
}

/** Cuadro donde empieza un compás de una parte. */
export function barStart(song: Song, section: Section, bar: number): number {
  const { bars } = marks(song);
  return bars[passed(bars, section.start) - 1 + bar] ?? section.start;
}

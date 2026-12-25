import type { BandTrack } from "../audio/media-host";
import { kindOf, LONGEST_NAME, type Part } from "../song/arrangement";
import type { Pieces } from "../song/arrangements";
import { usualName } from "../song/key";
import {
  drawing,
  type Outlines,
  type Recording,
  reordered,
  type Track,
  UNTITLED,
} from "../song/recording";
import { keyIn, laidOut, lengthOf, type Score, wordsIn } from "../song/score";

/** Lo mismo que en `wf-band`: siempre toca a esta frecuencia. */
export const RATE = 44_100;

/** Quiénes pueden tocar, en el orden en que van en la mezcla. */
export const PLAYERS: Record<BandTrack, Pick<Track, "name" | "kind">> = {
  drums: { name: "Batería", kind: "drums" },
  percussion: { name: "Percusión", kind: "drums" },
  bass: { name: "Bajo", kind: "bass" },
  acoustic: { name: "Guitarra acústica", kind: "guitar" },
  electric: { name: "Guitarra eléctrica", kind: "guitar" },
  piano: { name: "Piano", kind: "keys" },
  organ: { name: "Órgano", kind: "keys" },
  strings: { name: "Cuerdas", kind: "strings" },
};
export const EVERYONE = Object.keys(PLAYERS) as BandTrack[];

/** Lo que tocó uno: su archivo, y su dibujo. */
export interface Played {
  who: BandTrack;
  file: string;
  outline: Uint8Array;
}

export interface Ingredients {
  id: string;
  title: string;
  credits: string;
  score: Score;
  played: readonly Played[];
  /** Hasta cuándo queda algo sonando, en segundos. */
  fades: number;
  /** Cómo estaba, si ya la habían armado: lo que ajustaron después no se pierde. */
  before?: Recording | undefined;
}

/** La canción que queda guardada cuando la banda ya la tocó. El primer compás empieza justo con los archivos. */
export function compose(ingredients: Ingredients): { recording: Recording; outlines: Outlines } {
  const { id, title, credits, score, played, fades, before } = ingredients;
  const outlines = played.map(({ outline }) => outline);
  const tracks = played.map(({ who, file }): Track => {
    const own = before?.tracks.find((track) => track.id === who);
    // El nombre fijo es para que la mezcla se acuerde de cada uno aunque se la arme de nuevo.
    return { on: true, damaged: false, ...PLAYERS[who], ...own, id: who, file };
  });
  const { bpm, beatsPerBar, beatUnit } = score;
  const { bars, all, seconds } = lengthOf(score);
  const span = { first: 0, bars: all, pickup: 0 };
  const tempo = [{ start: 0, bpm, beatsPerBar, beatUnit, bars: all }];

  const pieces = laidOut(score);
  const parts: Part[] = [];
  const lines: { text: string; bar: number }[] = [];
  const chords: string[] = [];
  for (const [turn, { piece }] of score.order.entries()) {
    const own = pieces[piece];
    if (!own || !bars[turn]) continue;
    const from = chords.length;
    const name = own.name.slice(0, LONGEST_NAME);
    parts.push({ bar: from, name, kind: kindOf(name), early: 0 });
    const words = wordsIn(own);
    lines.push(...words.lines.map((line) => ({ ...line, bar: from + line.bar })));
    for (let bar = 0; bar < own.bars; bar++) chords.push(words.chords[bar] ?? "");
  }

  const key = usualName(keyIn(score));
  // El tono que corrigieron a mano vale, salvo que ahora sea otra canción.
  const kept = before?.score && usualName(keyIn(before.score)) === key ? before.key : key;
  const recording: Recording = {
    id,
    added: before?.added ?? Date.now(),
    title: title || UNTITLED,
    credits,
    key: kept,
    otherKey: null,
    sampleRate: RATE,
    sound: { start: 0, end: seconds, fades: Math.max(seconds, fades) },
    tracks,
    left: [],
    tempo,
    tempoSource: "hand",
    ...span,
    parts,
    partsSource: "hand",
    ...reordered(
      { order: before?.order ?? null, others: before?.others },
      moved(before?.parts ?? [], parts),
      parts.length,
    ),
    lines,
    chords,
    wave: drawing(tracks, outlines, tempo, span),
    spoken: [],
    manner: before?.manner,
    score,
  };
  return { recording, outlines };
}

/** Dónde quedó cada parte: el segundo coro sigue siendo el segundo coro. */
function moved(before: readonly Part[], now: readonly Part[]): Pieces {
  const nth = (parts: readonly Part[]) => {
    const times = new Map<string, number>();
    return parts.map(({ name }) => {
      const time = times.get(name) ?? 0;
      times.set(name, time + 1);
      return `${name} ${time}`;
    });
  };
  const places = nth(now);
  return nth(before).map((name) => places.flatMap((place, at) => (place === name ? at : [])));
}

/** Cuánto ocupa sin comprimir. */
export const bytesOf = (score: Score) =>
  lengthOf(score).seconds *
  RATE *
  score.band.reduce((sum, who) => sum + (who === "bass" ? 2 : 4), 0);

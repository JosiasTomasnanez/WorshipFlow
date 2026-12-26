/** En qué tono y a qué tempo se toca una canción. La grabación no cambia: se prepara otra versión. */
import { recall, remember } from "../ui/memory";
import type { Song } from "./demo";
import { raised, raisedChords, raisedLine } from "./key";

export interface Manner {
  /** Cuántos semitonos más arriba que la grabación. Negativo es más abajo. */
  shift: number;
  /** Cuántas veces más rápido que la grabación. */
  speed: number;
}

export const AS_RECORDED: Manner = { shift: 0, speed: 1 };

/** Más lejos que esto, en tempo, los golpes quedan demasiado juntos o demasiado sueltos. */
export const SLOWEST = 0.8;
export const FASTEST = 1.25;
/** Desde acá se empieza a notar que no es la grabación. */
const FAR = { shift: 4, speed: 0.1 };

export const sameManner = (one: Manner, other: Manner) =>
  one.shift === other.shift && one.speed === other.speed;
export const isRecorded = (manner: Manner) => sameManner(manner, AS_RECORDED);
export const isFar = ({ shift, speed }: Manner) =>
  Math.abs(shift) >= FAR.shift || Math.abs(speed - 1) > FAR.speed + 1e-6;

/** Lo que hay que acelerarla para que vaya a ese tempo. Los dos, como se los muestra: en números enteros. */
export function speedTo(recorded: number, tempo: number): number {
  // Elegir el que ya tiene es no cambiarlo, aunque se haya grabado a 71,8.
  if (tempo === Math.round(recorded)) return 1;
  const speed = Math.min(FASTEST, Math.max(SLOWEST, tempo / recorded));
  // Con seis decimales, en diez minutos no llega a correrse ni una milésima de segundo.
  return Math.round(speed * 1e6) / 1e6;
}

/** Lo que se cuenta de una canción en una lista. */
export interface Facts {
  key: string;
  tempo: number;
  seconds: number;
}

/** El tono, el tempo y lo que dura, si se la toca de esa manera. `recorded` es con el tempo sin redondear. */
export const factsIn = ({ key, tempo, seconds }: Facts, { shift, speed }: Manner): Facts => ({
  key: raised(key, shift),
  tempo: Math.round(tempo * speed),
  seconds: seconds / speed,
});

/** La canción escrita en otro tono: los acordes, y nada más. Suena donde sonaba. */
export function written(song: Song, shift: number): Song {
  if (shift === 0) return song;
  const key = raised(song.key, shift);
  return {
    ...song,
    key,
    sections: song.sections.map((section) => ({
      ...section,
      lines: section.lines.map((line) => ({ ...line, text: raisedLine(line.text, shift, key) })),
      chords: section.chords.map((chords) => raisedChords(chords, shift, key)),
    })),
  };
}

/**
 * La misma canción, en otro tono y a otro tempo. Los compases son los mismos: lo que se haya armado con ella
 * vale igual. Va antes de darle un orden, porque ahí se hacen cuentas con cuadros enteros.
 */
export function inManner(song: Song, manner: Manner): Song {
  if (isRecorded(manner)) return song;
  const { shift, speed } = manner;
  const { timeline } = song;
  const { key, sections } = written(song, shift);
  /** Dónde queda un cuadro de la grabación. Es la misma cuenta que en `wf-stretch`. */
  const now = (frame: number) => Math.round(frame / speed);
  return {
    ...song,
    key,
    tempo: song.tempo * speed,
    sections: sections.map((section) => ({
      ...section,
      start: now(section.start),
      end: now(section.end),
    })),
    timeline: {
      ...timeline,
      length: now(timeline.length),
      beats: timeline.beats.map((beat) => ({ ...beat, frame: now(beat.frame) })),
      sections: timeline.sections.map(({ start, early, turns }) => ({
        ...(turns && { turns }),
        start: now(start),
        // Se entra en un golpe, y ese golpe también se corrió.
        early: now(start) - now(start - early),
      })),
      cuts: timeline.cuts.map(({ at, from }) => ({ at: now(at), from: now(from) })),
      fadeFrom: now(timeline.fadeFrom),
    },
  };
}

const TONES = [
  "",
  "medio tono",
  "un tono",
  "un tono y medio",
  "dos tonos",
  "dos tonos y medio",
  "tres tonos",
];

/** Dicho como lo diría un músico: «Un tono más abajo y más lenta que la grabación». */
export function described({ shift, speed }: Manner, begins = false): string {
  const tone = shift === 0 ? "" : `${TONES[Math.abs(shift)]} más ${shift > 0 ? "arriba" : "abajo"}`;
  const pace = speed === 1 ? "" : `más ${speed > 1 ? "rápida" : "lenta"}`;
  const words = [tone, pace].filter(Boolean).join(" y ");
  const text = words ? `${words} que la grabación` : "como se grabó";
  return begins ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

const KEY = "tono";

/** Cómo va siempre el himno de ejemplo. Las canciones cargadas lo guardan con ellas. */
export function savedManner(id: string): Manner {
  const { shift, speed } = (recall(`${KEY} ${id}`) ?? {}) as Partial<Manner>;
  const known =
    Number.isInteger(shift) && Math.abs(shift as number) <= 6 && typeof speed === "number";
  return known && speed >= SLOWEST && speed <= FASTEST
    ? { shift: shift as number, speed }
    : AS_RECORDED;
}

export const saveManner = (id: string, manner: Manner) =>
  remember(`${KEY} ${id}`, isRecorded(manner) ? null : manner);

import { type Arrangement, type Item, kindOf, LONGEST_NAME, type Part, recut } from "./arrangement";
import type { Line, Song } from "./demo";
import { barAt, bars, EARLY, mainTempo, pulse, type Span, type Tempo, trim } from "./grid";
import { calledBy, partsByEar, partsByVoice, type Spoken } from "./suggest";

/** Una pista guardada en el equipo. */
export interface Track {
  /** Único en la canción: con esto la mezcla se acuerda de cada una. */
  id: string;
  /** Cómo se llama su archivo, en la carpeta de las pistas. */
  file: string;
  name: string;
  /** Su familia: con cuáles va junta en la mezcla. */
  kind: string;
  /** Suena. El click que trae la canción y la mezcla de referencia no: se oirían de más. */
  on: boolean;
  /** Llegó cortada o con un pedazo roto. */
  damaged: boolean;
}

/** Algo que venía con la canción y no quedó. */
export interface LeftOut {
  name: string;
  /** No tiene nada grabado, es de un tipo que no se puede leer, o está todo dañado. */
  reason: "silent" | "unsupported" | "unreadable";
}

/** Cuando no se encontró cómo se llama. */
export const UNTITLED = "Sin título";

/** De dónde salió el tempo. */
export type TempoSource = "click" | "music" | "guess" | "hand";
/** De dónde salieron las partes: de la voz guía, de los instrumentos que entran y salen, o de ustedes. */
export type PartsSource = "voice" | "ear" | "hand";

/** Una canción cargada por ustedes, como queda guardada en este equipo. */
export interface Recording extends Span {
  id: string;
  /** Cuándo se cargó, en milisegundos. */
  added: number;
  title: string;
  credits: string;
  key: string;
  /** El otro tono que podría ser: a oído, un tono mayor y su relativo menor casi no se distinguen. */
  otherKey: string | null;
  sampleRate: number;
  /** Entre qué segundos de los archivos suena la banda, y hasta cuándo queda algo sonando. */
  sound: { start: number; end: number; fades: number };
  tracks: readonly Track[];
  left: readonly LeftOut[];
  tempo: readonly Tempo[];
  tempoSource: TempoSource;
  parts: readonly Part[];
  partsSource: PartsSource;
  /** En qué orden se tocan, o `null` si va como se grabó. */
  order: readonly Item[] | null;
  /** La letra, con el compás donde empieza cada renglón, contando desde el primero que se toca. */
  lines: readonly Line[];
  /** Los acordes de cada compás, si se saben. */
  chords: readonly string[];
  /** El dibujo del sonido: `WAVE` pedacitos por compás, de 0 a 100. */
  wave: readonly number[];
  /** Lo que dice la voz guía. */
  spoken: readonly Spoken[];
}

/** Pedacitos por compás del dibujo. */
export const WAVE = 16;
/** Cuántos puntos por segundo trae el dibujo de cada pista. Es el mismo número que en `wf-intake`. */
export const POINTS = 20;

/** Cuando no se encontró ningún pulso: se puede tocar igual, y después marcarlo. */
export const NO_TEMPO: Tempo = { start: 0, bpm: 75, beatsPerBar: 4, beatUnit: 4, bars: 1 };

/** El click y la voz orientan a los músicos, y la referencia es la canción entera: no son la banda. */
const NOT_THE_BAND = new Set(["click", "guide", "reference"]);
export const inTheBand = ({ kind }: Pick<Track, "kind">) => !NOT_THE_BAND.has(kind);

export const playing = ({ tracks }: Pick<Recording, "tracks">) =>
  tracks.filter((track) => track.on);

/** Lo que se toca, con todo en cuadros y contando desde donde empieza a sonar. */
export function toSong(recording: Recording): Song {
  const { sampleRate, tempo, first, pickup, sound } = recording;
  const all = bars(tempo, first - 1, recording.bars + 2);
  const [before = [], ...rest] = all;
  const after = rest.pop() ?? [];
  const lead = pickup > 0 ? before.slice(-pickup) : [];
  const base = Math.round(((lead[0] ?? rest[0]?.[0]) as number) * sampleRate);
  const frame = (seconds: number) => Math.round(seconds * sampleRate) - base;

  const beats = [
    ...lead.map((time) => ({ frame: frame(time), downbeat: false })),
    ...rest.flatMap((beats) =>
      beats.map((time, beat) => ({ frame: frame(time), downbeat: beat === 0 })),
    ),
  ];
  const start = frame(rest[0]?.[0] as number);
  const end = frame(after[0] as number);
  const length = Math.max(end, frame(sound.fades));
  const main = mainTempo(tempo) ?? NO_TEMPO;
  const whole: Song = {
    id: recording.id,
    title: recording.title,
    credits: recording.credits,
    key: recording.key,
    tempo: Math.round(pulse(main) * 10) / 10,
    beatsPerBar: main.beatsPerBar,
    beatUnit: main.beatUnit,
    stems: playing(recording).map(({ id, name, kind }) => ({ id, name, kind })),
    sections: [
      {
        name: "",
        kind: "interlude",
        start,
        end,
        bars: recording.bars,
        early: pickup,
        lines: recording.lines,
        chords: Array.from({ length: recording.bars }, (_, bar) => recording.chords[bar] ?? ""),
        wave: recording.wave,
      },
    ],
    timeline: {
      sampleRate,
      length,
      beats,
      sections: [
        { start, early: start },
        { start: end, early: 0 },
      ],
      cuts: [{ at: 0, from: base }],
      fadeFrom: length,
    },
  };
  return recut(whole, withPickup(recording));
}

/** Qué tan fuerte suena, de 0 a 1, guardado en un byte. Con la raíz, lo suave no se pierde. */
export const pack = (levels: Float32Array) =>
  Uint8Array.from(levels, (level) => Math.round(255 * Math.sqrt(Math.min(1, level))));
export const unpack = (byte: number) => (byte / 255) ** 2;

/** El dibujo de cada pista, en el orden de `tracks`. */
export type Outlines = readonly Uint8Array[];

const DECIBEL = 20 / Math.LN10;

/** Por debajo de esto una pista está en silencio, aunque el micrófono siga abierto. */
const QUIET = -44;
/** Hasta acá se deja sonar lo que se va apagando. */
const GONE = -66;

/** Entre qué segundos suena la banda. Cada pista se compara con lo más fuerte de ella misma. */
export function soundOf(tracks: readonly Track[], outlines: Outlines): Recording["sound"] {
  let [start, end, fades] = [Number.POSITIVE_INFINITY, 0, 0];
  const band = tracks.some(inTheBand) ? inTheBand : () => true;
  for (const [index, track] of tracks.entries()) {
    const outline = outlines[index] ?? new Uint8Array();
    if (!band(track)) continue;
    const loudest = DECIBEL * Math.log(unpack(outline.reduce((max, one) => Math.max(max, one), 1)));
    const over = (floor: number) => (byte: number) =>
      byte > 0 && DECIBEL * Math.log(unpack(byte)) - loudest > floor;
    const from = outline.findIndex(over(QUIET));
    if (from < 0) continue;
    start = Math.min(start, from / POINTS);
    end = Math.max(end, (outline.findLastIndex(over(QUIET)) + 1) / POINTS);
    fades = Math.max(fades, (outline.findLastIndex(over(GONE)) + 1) / POINTS);
  }
  return end > 0 ? { start, end, fades } : { start: 0, end: 1, fades: 1 };
}

/** El dibujo de la banda entera, compás por compás. */
export function drawing(
  tracks: readonly Track[],
  outlines: Outlines,
  tempo: readonly Tempo[],
  span: Span,
): number[] {
  const heard = outlines.filter((_, index) => {
    const track = tracks[index];
    return track?.on && (inTheBand(track) || !tracks.some((one) => one.on && inTheBand(one)));
  });
  const starts = bars(tempo, span.first, span.bars + 1).map((beats) => beats[0] as number);
  const levels = starts.slice(1).flatMap((end, bar) => {
    const start = starts[bar] as number;
    return Array.from({ length: WAVE }, (_, slot) => {
      const from = Math.floor((start + ((end - start) * slot) / WAVE) * POINTS);
      const to = Math.max(
        from + 1,
        Math.floor((start + ((end - start) * (slot + 1)) / WAVE) * POINTS),
      );
      let loudest = 0;
      for (let point = Math.max(0, from); point < to; point++) {
        const power = heard.reduce((sum, one) => sum + unpack(one[point] ?? 0) ** 2, 0);
        loudest = Math.max(loudest, power);
      }
      return Math.sqrt(loudest);
    });
  });
  // Un golpe suelto más fuerte que todo no puede achatar el resto del dibujo.
  const top = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.99)] || 1;
  return levels.map((level) => Math.round(100 * Math.min(1, level / top) ** 0.8));
}

/** Qué tan fuerte suena cada pista de la banda en cada compás, en decibeles desde lo suyo más fuerte. */
export function levelsByBar(
  tracks: readonly Track[],
  outlines: Outlines,
  tempo: readonly Tempo[],
  span: Span,
): number[][] {
  const starts = bars(tempo, span.first, span.bars + 1).map((beats) => beats[0] as number);
  return outlines
    .filter((_, index) => tracks[index] && inTheBand(tracks[index]))
    .map((outline) => {
      const power = starts.slice(1).map((end, bar) => {
        const from = Math.max(0, Math.round((starts[bar] as number) * POINTS));
        const piece = outline.subarray(from, Math.max(from + 1, Math.round(end * POINTS)));
        return piece.reduce((sum, byte) => sum + unpack(byte) ** 2, 0) / Math.max(1, piece.length);
      });
      const loudest = Math.max(...power, 1e-9);
      return power.map((one) =>
        Math.max(-60, (DECIBEL / 2) * Math.log(Math.max(one, 1e-12) / loudest)),
      );
    });
}

/** Las partes que se proponen al cargarla. Con pocos anuncios, la voz guía no alcanza para separarla. */
export function suggested(
  { spoken, tracks }: Pick<Recording, "spoken" | "tracks">,
  outlines: Outlines,
  tempo: readonly Tempo[],
  span: Span,
): Pick<Recording, "parts" | "partsSource"> {
  const announced = partsByVoice(spoken, tempo, span);
  if (announced.length >= FEWEST_ANNOUNCED) return { parts: announced, partsSource: "voice" };
  const levels = levelsByBar(tracks, outlines, tempo, span);
  return { parts: partsByEar(levels, span.bars), partsSource: "ear" };
}
const FEWEST_ANNOUNCED = 3;

/**
 * La misma canción contada de otra manera. La letra y lo que cortaron ustedes quedan en el momento donde
 * estaban, aunque ahí ahora sea otro compás. Las partes que se propusieron solas se buscan de nuevo.
 */
export function retimed(
  recording: Recording,
  tempo: readonly Tempo[],
  outlines: Outlines,
): Recording {
  const span = trim(tempo, recording.sound.start, recording.sound.end);
  const starts = bars(recording.tempo, recording.first, recording.bars).map((beats) => beats[0]);
  const moved = (bar: number) => {
    const time = starts[bar] ?? 0;
    const near = barAt(tempo, time);
    const [here = [], next = []] = bars(tempo, near, 2);
    // Justo por la mitad, el de antes: es peor perder el comienzo que oír un poco de lo anterior.
    const closer = time - (here[0] as number) <= (next[0] as number) - time ? near : near + 1;
    return Math.min(span.bars - 1, Math.max(0, closer - span.first));
  };
  const beatsPerBar = mainTempo(tempo)?.beatsPerBar ?? 4;
  const cuts = recording.parts
    .map((part, index) => ({
      ...part,
      bar: index === 0 ? 0 : moved(part.bar),
      early: Math.min(part.early, beatsPerBar),
    }))
    // Dos partes no pueden empezar en el mismo compás.
    .filter((part, index, all) => index === 0 || part.bar > (all[index - 1] as Part).bar);
  const byHand = recording.partsSource === "hand";
  const { parts, partsSource } = byHand
    ? { parts: cuts, partsSource: "hand" as const }
    : suggested(recording, outlines, tempo, span);
  const chords: string[] = Array(span.bars).fill("");
  for (const [bar, chord] of recording.chords.entries()) {
    // Un acorde va en el compás donde suena, y no en el más cercano.
    const at = barAt(tempo, (starts[bar] ?? 0) + EARLY) - span.first;
    if (chord && at in chords) chords[at] = `${chords[at]} ${chord}`.trim();
  }
  return {
    ...recording,
    ...span,
    tempo,
    parts,
    partsSource,
    // Si alguna parte se perdió, el orden hablaría de otras.
    order: parts.length === recording.parts.length ? recording.order : null,
    lines: recording.lines.map((line) => ({ ...line, bar: moved(line.bar) })),
    chords,
    wave: drawing(recording.tracks, outlines, tempo, span),
  };
}

/** Con otras pistas prendidas, o de otra familia, puede cambiar dónde empieza la banda y cómo se la dibuja. */
export const retracked = (recording: Recording, tracks: readonly Track[], outlines: Outlines) =>
  retimed({ ...recording, tracks, sound: soundOf(tracks, outlines) }, recording.tempo, outlines);

/** Cómo se llama algo que dice la voz guía, todas las veces que lo dice. Vacío: no anuncia una parte. */
export function named(recording: Recording, which: number, name: string): Recording {
  const spoken = recording.spoken.map((one, index) => (index === which ? { ...one, name } : one));
  const parts = partsByVoice(spoken, recording.tempo, recording);
  const cuts = (list: readonly Part[]) => list.map(({ bar }) => bar).join();
  return {
    ...recording,
    spoken,
    parts,
    partsSource: "voice",
    // Si aparece o se va una parte, el orden hablaría de otras.
    order: cuts(parts) === cuts(recording.parts) ? recording.order : null,
  };
}

/** Les pone nombre a algunas partes, por su lugar. */
export function renamed(recording: Recording, names: ReadonlyMap<number, string>): Recording {
  if (recording.partsSource === "voice") {
    const called = calledBy(recording.spoken);
    const wanted = new Map<number, string>();
    const agree = [...names].every(([part, name]) => {
      const which = called.indexOf(recording.parts[part]?.name ?? "");
      const known = wanted.get(which) ?? name;
      wanted.set(which, name);
      return which >= 0 && known === name;
    });
    // Si a lo que la voz dice igual le va el mismo nombre todas las veces, se la sigue a ella.
    if (agree) {
      return [...wanted].reduce((now, [which, name]) => named(now, which, name), recording);
    }
  }
  const parts = recording.parts.map((part, index) => {
    const name = names.get(index)?.slice(0, LONGEST_NAME);
    return name && name !== part.name ? { ...part, name, kind: kindOf(name) } : part;
  });
  const changed = parts.some((part, index) => part !== recording.parts[index]);
  return changed ? { ...recording, parts, partsSource: "hand" } : recording;
}

/** De qué compás a qué compás va una parte, contando desde el primero que se toca. */
export const spanOf = (
  { parts, bars }: Pick<Recording, "parts" | "bars">,
  part: number,
): [from: number, to: number] => [parts[part]?.bar ?? 0, parts[part + 1]?.bar ?? bars];

/** En qué segundo de los archivos empieza un compás, contando desde el primero que se toca. */
export const startOf = ({ tempo, first }: Pick<Recording, "tempo" | "first">, bar: number) =>
  bars(tempo, first + bar, 1)[0]?.[0] ?? 0;

/** Cómo quedó armada: por dónde se corta y en qué orden va. */
export const arrangementOf = (recording: Recording): Arrangement => ({
  parts: withPickup(recording),
  order: recording.order ?? recording.parts.map((_, part) => part),
});

/** La misma canción, armada de otra manera. */
export function rearranged(recording: Recording, { parts, order }: Arrangement): Recording {
  const cut = JSON.stringify(parts) !== JSON.stringify(withPickup(recording));
  const inOrder = order.length === parts.length && order.every((part, at) => part === at);
  return {
    ...recording,
    parts,
    partsSource: cut ? "hand" : recording.partsSource,
    order: inOrder ? null : order,
  };
}

/** La primera parte se adelanta lo que se adelanta la banda. */
const withPickup = ({ parts, pickup }: Pick<Recording, "parts" | "pickup">): readonly Part[] =>
  parts.map((part, index) => (index === 0 ? { ...part, early: pickup } : part));

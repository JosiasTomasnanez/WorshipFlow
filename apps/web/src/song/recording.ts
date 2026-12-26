import { type Item, kindOf, LONGEST_NAME, type Part, recut } from "./arrangement";
import { type Arrangements, followed, type Pieces, piecesOf, type Variant } from "./arrangements";
import type { Line, Song } from "./demo";
import {
  barAt,
  bars,
  EARLY,
  mainTempo,
  nearestBar,
  pulse,
  type Span,
  type Tempo,
  trim,
} from "./grid";
import type { Manner } from "./manner";
import type { Medley } from "./medley";
import { partOf } from "./scene";
import type { Score } from "./score";
import { calledBy, partsByEar, partsByVoice, type Spoken } from "./suggest";
import { type Color, colorsIn, painted } from "./tone";

/** Una pista guardada en el equipo. */
export interface Track {
  /** Único en la canción: con esto la mezcla se acuerda de cada una. */
  id: string;
  /** Cómo se llama su archivo, en la carpeta de las pistas. */
  file: string;
  name: string;
  /** Su familia: con cuáles va junta en la mezcla. */
  kind: string;
  /** Se la abre para tocar. El click que trae la canción no: lo hace la app. */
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

/** El ZIP del que salió una canción, y cuál de las que trae es. Casi siempre trae una. */
export interface Source {
  name: string;
  size: number;
  at: number;
  of: number;
}

/** Cuando no se encontró cómo se llama. */
export const UNTITLED = "Sin título";

/** De dónde salió el tempo. */
export type TempoSource = "click" | "music" | "guess" | "hand";
/** De dónde salieron las partes: de la voz guía, de los instrumentos que entran y salen, o de ustedes. */
export type PartsSource = "voice" | "ear" | "hand";

/**
 * Dónde empieza y dónde termina, si lo eligieron ustedes. En segundos de los archivos: así queda en su
 * lugar aunque después se corrija el tempo.
 */
export interface Ends {
  /** Donde empieza el primer compás. Sin él, donde entra la banda. */
  start?: number | undefined;
  /** Donde termina el último. Sin él, donde termina la banda. */
  end?: number | undefined;
  /** Si la banda seguía, se la apaga de a poco en vez de dejar sonar un golpe. */
  slowly?: boolean | undefined;
}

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
  ends?: Ends | undefined;
  tracks: readonly Track[];
  left: readonly LeftOut[];
  tempo: readonly Tempo[];
  tempoSource: TempoSource;
  parts: readonly Part[];
  partsSource: PartsSource;
  /** En qué orden la tocan siempre, o `null` si va como se grabó. */
  order: readonly Item[] | null;
  /** Los demás órdenes que armaron: uno corto, el de un día especial. */
  others?: readonly Variant[] | undefined;
  /** La letra, con el compás donde empieza cada renglón, contando desde el primero que se toca. */
  lines: readonly Line[];
  /** Los acordes de cada compás, si se saben. */
  chords: readonly string[];
  /** El dibujo del sonido: `WAVE` pedacitos por compás, de 0 a 100. */
  wave: readonly number[];
  /** Lo que dice la voz guía. */
  spoken: readonly Spoken[];
  /** En qué tono y a qué tempo la tocan siempre. Sin esto, como se grabó. */
  manner?: Manner | undefined;
  /** De qué es: Navidad, Santa Cena. Sirve para encontrarla. */
  themes?: readonly string[] | undefined;
  /** A qué hora empieza siempre en el código de tiempo para las luces. Sin esto, según el repertorio. */
  hour?: number | undefined;
  /** De qué ZIP salió, para no cargarlo dos veces al elegir una carpeta entera. */
  source?: Source | undefined;
  /** Si la armaron con los acordes, qué escribieron: de acá salieron las pistas. */
  score?: Score | undefined;
  /** Si tiene partes de otras canciones, cuáles son y de dónde salieron. */
  medley?: Medley | undefined;
  /** Vino entera, y la app la separó en estas pistas. */
  split?: true | undefined;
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

/** Cuáles hacen de banda. Sin instrumentos sueltos, la canción entera; y si tampoco está, lo que haya. */
export function bandOf(tracks: readonly Pick<Track, "kind">[]): typeof inTheBand {
  if (tracks.some(inTheBand)) return inTheBand;
  const whole = ({ kind }: Pick<Track, "kind">) => kind === "reference";
  return tracks.some(whole) ? whole : () => true;
}

export const playing = ({ tracks }: Pick<Recording, "tracks">) =>
  tracks.filter((track) => track.on);

/** Los compases que se tocan: donde suena la banda, salvo que hayan elegido ustedes. */
export function playedSpan(
  tempo: readonly Tempo[],
  sound: Recording["sound"],
  { start, end }: Ends = {},
): Span {
  const found = trim(tempo, sound.start, sound.end);
  const first = start === undefined ? found.first : nearestBar(tempo, start);
  // Por la mitad de un compás, mejor que sobre: el final no se pierde.
  const after = end === undefined ? found.first + found.bars : nearestBar(tempo, end + EARLY);
  return {
    first,
    bars: Math.max(1, after - first),
    // El envión es el de la banda cuando entra. Desde otro compás ya venía sonando, o todavía no.
    pickup: first === found.first ? found.pickup : 0,
  };
}

/** Eligieron terminar antes que la banda: hay que apagar lo que sigue. */
export function cutShort(recording: Pick<Recording, "tempo" | "sound" | "ends" | keyof Span>) {
  const { tempo, sound, ends, first, bars } = recording;
  const found = trim(tempo, sound.start, sound.end);
  return ends?.end !== undefined && first + bars < found.first + found.bars;
}

/** Los segundos en que se apaga de a poco. Los mismos que «Terminar», al tocar. */
const SLOWLY = 5;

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
  // Cortada en el medio, el golpe que venía después suena y se va: justo ahí parecería un error.
  const lastBar = end - frame(rest.at(-1)?.[0] as number);
  const fading = recording.ends?.slowly ? SLOWLY * sampleRate : lastBar;
  const cut = cutShort(recording);
  const length = cut ? end + fading : Math.max(end, frame(sound.fades));
  const main = mainTempo(tempo) ?? NO_TEMPO;
  const whole: Song = {
    id: recording.id,
    title: recording.title,
    credits: recording.credits,
    key: recording.key,
    tempo: pulse(main),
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
        // Si termina antes de lo que se grabó, la voz que traiga la canción anunciaría una parte que no está.
        { start, early: start, ...(cut && { turns: true }) },
        { start: end, early: 0 },
      ],
      cuts: [{ at: 0, from: base }],
      fadeFrom: cut ? end : length,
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
  const band = bandOf(tracks);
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
  const band = bandOf(playing({ tracks }));
  const heard = outlines.filter((_, index) => {
    const track = tracks[index];
    return track?.on && band(track);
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
  const band = bandOf(tracks);
  return outlines
    .filter((_, index) => tracks[index] && band(tracks[index]))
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
  const span = playedSpan(tempo, recording.sound, recording.ends);
  const starts = bars(recording.tempo, recording.first, recording.bars).map((beats) => beats[0]);
  // Justo por la mitad va el de antes: es peor perder el comienzo que oír un poco de lo anterior.
  const moved = (bar: number) =>
    Math.min(span.bars - 1, Math.max(0, nearestBar(tempo, starts[bar] ?? 0) - span.first));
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
  const pieces = piecesOf(
    momentsOf(recording, recording.parts),
    momentsOf({ tempo, first: span.first, bars: span.bars }, parts),
  );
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
    ...reordered(recording, pieces, parts.length),
    lines: recording.lines.map((line) => ({ ...line, bar: moved(line.bar) })),
    chords,
    wave: drawing(recording.tracks, outlines, tempo, span),
  };
}

/** Con otras pistas prendidas, o de otra familia, puede cambiar dónde empieza la banda y cómo se la dibuja. */
export function retracked(recording: Recording, tracks: readonly Track[], outlines: Outlines) {
  // La que armó la app empieza y termina donde ella la armó, toque quien toque. La que separó, donde suena entera.
  const made = recording.score || recording.medley || recording.split;
  const sound = made ? recording.sound : soundOf(tracks, outlines);
  return retimed({ ...recording, tracks, sound }, recording.tempo, outlines);
}

/** Cómo se llama algo que dice la voz guía, todas las veces que lo dice. Vacío: no anuncia una parte. */
export function named(recording: Recording, which: number, name: string): Recording {
  const color = colorsIn(recording.spoken).get(name);
  const spoken = recording.spoken.map((one, index) =>
    index === which ? { ...one, name, color } : one,
  );
  const parts = partsByVoice(spoken, recording.tempo, recording);
  const pieces = piecesOf(momentsOf(recording, recording.parts), momentsOf(recording, parts));
  return {
    ...recording,
    ...reordered(recording, pieces, parts.length),
    ...{ spoken, parts, partsSource: "voice" },
  };
}

/** Pone los nombres que entendió la app. Lo que ya nombró alguien no se toca. */
export function understood(recording: Recording, names: readonly (string | null)[]): Recording {
  if (recording.partsSource !== "voice") return recording;
  const put = (all: readonly (string | null)[]) =>
    all.reduce<Recording>((now, name, which) => {
      const free = now.spoken[which]?.name === null;
      return free && name !== null ? named(now, which, name) : now;
    }, recording);
  const whole = put(names);
  // Si casi nada de lo que dice fuera una parte, la canción quedaría sin partir: es más probable que entendió mal.
  return whole.parts.length >= FEWEST_ANNOUNCED ? whole : put(names.map((name) => name || null));
}

/** Les pone nombre a algunas partes, por su lugar. */
export function renamed(recording: Recording, names: ReadonlyMap<number, string>): Recording {
  if (recording.partsSource === "voice") {
    const called = calledBy(recording.spoken);
    const wanted = new Map<number, string>();
    const agree = [...names].every(([part, name]) => {
      const now = recording.parts[part]?.name ?? "";
      const which = called.indexOf(now);
      // Dos cosas que dice distinto pueden llamarse igual, y por el nombre no se sabe de cuál es esta parte.
      const sure = name === now || called.lastIndexOf(now) === which;
      const known = wanted.get(which) ?? name;
      wanted.set(which, name);
      return which >= 0 && sure && known === name;
    });
    // Si a lo que la voz dice igual le va el mismo nombre todas las veces, se la sigue a ella.
    if (agree) {
      return [...wanted].reduce((now, [which, name]) => named(now, which, name), recording);
    }
  }
  const colors = colorsIn(recording.parts);
  const parts = recording.parts.map((part, index) => {
    const name = names.get(index)?.slice(0, LONGEST_NAME);
    return name && name !== part.name
      ? { ...part, name, kind: kindOf(name), color: colors.get(name) }
      : part;
  });
  const changed = parts.some((part, index) => part !== recording.parts[index]);
  return changed ? { ...recording, parts, partsSource: "hand" } : recording;
}

/** Las que se llaman así van de ese color, o del suyo si no se dice cuál. */
export function repainted(recording: Recording, name: string, color?: Color): Recording {
  const parts = painted(recording.parts, name, color);
  const spoken = painted(recording.spoken, name, color);
  const same = parts === recording.parts && spoken === recording.spoken;
  return same ? recording : { ...recording, parts, spoken };
}

/** De qué compás a qué compás va una parte, contando desde el primero que se toca. */
export const spanOf = (
  { parts, bars }: Pick<Recording, "parts" | "bars">,
  part: number,
): [from: number, to: number] => [parts[part]?.bar ?? 0, parts[part + 1]?.bar ?? bars];

/** En qué segundo de los archivos empieza un compás, contando desde el primero que se toca. */
export const startOf = ({ tempo, first }: Pick<Recording, "tempo" | "first">, bar: number) =>
  bars(tempo, first + bar, 1)[0]?.[0] ?? 0;

/** Cómo quedó armada: por dónde se corta, en qué orden va siempre y cuáles son los demás. */
export const arrangementsOf = (recording: Recording): Arrangements => ({
  parts: withPickup(recording),
  order: recording.order ?? recording.parts.map((_, part) => part),
  others: recording.others ?? [],
});

/** La misma canción, armada de otra manera. */
export function rearranged(
  recording: Recording,
  { parts, order, others }: Arrangements,
): Recording {
  // Con otro color siguen siendo las que anuncia la voz.
  const plain = (all: readonly Part[]) =>
    JSON.stringify(all.map((part) => ({ ...part, color: undefined })));
  const cut = plain(parts) !== plain(withPickup(recording));
  const colors = colorsIn(parts);
  const called = calledBy(recording.spoken);
  return {
    ...recording,
    parts,
    spoken: recording.spoken.map((one, which) => ({
      ...one,
      color: colors.get(called[which] ?? ""),
    })),
    partsSource: cut ? "hand" : recording.partsSource,
    order: asRecorded(order, parts.length) ? null : order,
    others: others.length > 0 ? others : undefined,
  };
}

const asRecorded = (order: readonly Item[], parts: number) =>
  order.length === parts && order.every((item, at) => item === at);

/** Todos los órdenes, dichos con otros cortes. Uno que se quedó sin nada grabado para tocar se va. */
export function reordered(
  { order, others }: Pick<Recording, "order" | "others">,
  pieces: Pieces,
  /** Cuántas partes hay ahora. */
  parts: number,
): Pick<Recording, "order" | "others"> {
  const sung = (one: readonly Item[]) => one.some((item) => partOf(item) !== null);
  const usual = order && followed(order, pieces);
  const left = others
    ?.map((one) => ({ ...one, order: followed(one.order, pieces) }))
    .filter((one) => sung(one.order));
  return {
    order: usual && sung(usual) && !asRecorded(usual, parts) ? usual : null,
    others: left?.length ? left : undefined,
  };
}

/** En qué segundo de los archivos empieza cada parte, y dónde termina la última. */
const momentsOf = (
  recording: Pick<Recording, "tempo" | "first" | "bars">,
  parts: readonly Part[],
) => [...parts.map(({ bar }) => bar), recording.bars].map((bar) => startOf(recording, bar));

/** La primera parte se adelanta lo que se adelanta la banda. */
const withPickup = ({ parts, pickup }: Pick<Recording, "parts" | "pickup">): readonly Part[] =>
  parts.map((part, index) => (index === 0 ? { ...part, early: pickup } : part));

/** Lo que va escrito en el archivo con el que una canción pasa de un equipo a otro. Las pistas van al lado. */
import type { BandTrack } from "../audio/media-host";
import { CLICK } from "../live/click";
import { MIX } from "../live/mix";
import { PAD_PLAN } from "../live/pad-plan";
import type { Part } from "../song/arrangement";
import { LONGEST, LONGEST_NAME } from "../song/arrangement";
import type { Variant } from "../song/arrangements";
import type { Line, SectionKind } from "../song/demo";
import { isEndless } from "../song/endless";
import type { Tempo } from "../song/grid";
import { tonic } from "../song/key";
import { FASTEST, type Manner, SLOWEST } from "../song/manner";
import { type Donor, type Medley, type Piece as MedleyPiece, MOST_SONGS } from "../song/medley";
import {
  type Ends,
  type LeftOut,
  type Recording,
  type Source,
  type Track,
  toSong,
  WAVE,
} from "../song/recording";
import { hintOf, type Item, isStaged, lessOf, partOf, sceneOf } from "../song/scene";
import { type Piece, type Row, type Score, type Style, type Turn, toBand } from "../song/score";
import {
  type Between,
  type Entry,
  MOST,
  type Moment,
  PASSES,
  type Planned,
  type Setlist,
} from "../song/setlist";
import type { Spoken } from "../song/suggest";
import { LONGEST_THEME, MOST_THEMES } from "../song/themes";
import { COLORS } from "../song/tone";
import { RATE } from "../voice/own";
import { type Check, either, flag, list, maybe, number, oneOf, shape, text, whole } from "./checks";

/** Así se llama adentro del ZIP. Con él al lado, las pistas vuelven a ser la canción tal como estaba. */
export const INDEX = "worshipflow.json";
const APP = "worshipflow";
/**
 * Se sube cuando una app de antes ya no lo entendería: desde esta una parte puede llevar una indicación.
 */
const VERSION = 5;
/** Con partes que terminan antes, o que cambian de a poco. */
const DETAILED = 4;
/** Con la voz guía que grabaron. */
const VOICED = 3;
/** Con cambios de sonido en alguna parte. */
const STAGED = 2;
/** La que alcanza si ninguna parte cambia cómo suena: esa la abren también las apps de antes. */
const PLAIN = 1;
/** Con más que esto no es una lista de canciones. */
export const LONGEST_INDEX = 100_000_000;

/** Dónde está una pista en el ZIP, y cómo saber si llegó entera. */
export interface Attached {
  path: string;
  size: number;
  crc: number;
}

/** Lo que cada canción guarda aparte: su mezcla, qué golpes marca el click y cuándo suena el pad. */
export const OWN = [MIX, CLICK, PAD_PLAN] as const;
export type Own = Partial<Record<(typeof OWN)[number], unknown>>;

export interface CopiedSong {
  recording: Recording;
  /** El archivo de cada pista, en el mismo orden. */
  files: readonly Attached[];
  /** El dibujo de cada una, en base 64. */
  outlines: readonly string[];
  own: Own;
}

/** Una palabra de la voz guía que grabaron: lo que dice, y el sonido en base 64. */
export interface CopiedWord {
  id: string;
  samples: string;
}

export interface Copy {
  songs: readonly CopiedSong[];
  setlists: readonly Setlist[];
  /** La voz guía que grabaron. Va en un archivo suyo, o en el primero de una copia de todo. */
  voice?: readonly CopiedWord[];
  /**
   * Cuándo se hizo, en milisegundos desde 1970: si dos traen la misma canción, se usa la más nueva. Los de antes no
   * lo dicen.
   */
  made?: number;
}

export function written({ songs, setlists, voice, made }: Copy): string {
  const items = songs.flatMap(({ recording: { order, others = [] } }) =>
    [order ?? [], ...others.map((one) => one.order)].flat(),
  );
  const detailed = (item: Item) => lessOf(item) || sceneOf(item)?.from || sceneOf(item)?.over;
  // La más vieja que alcance: así la abren también las apps que todavía no se actualizaron.
  const needs: [boolean, number][] = [
    [items.some((item) => hintOf(item) !== undefined), VERSION],
    [items.some(detailed), DETAILED],
    [voice !== undefined, VOICED],
    [items.some((item) => sceneOf(item) !== undefined), STAGED],
  ];
  const version = needs.find(([needed]) => needed)?.[1] ?? PLAIN;
  return JSON.stringify({ app: APP, version, made, songs, setlists, voice });
}

/** `newer`: la hizo una app más nueva que esta. */
export type CopyProblem = "damaged" | "newer";

export class CopyError extends Error {
  readonly problem: CopyProblem;

  constructor(problem: CopyProblem) {
    super(`copia: ${problem}`);
    this.problem = problem;
  }
}

const SECONDS = 4 * 3600;
const MOST_BARS = 5000;
const MOST_TRACKS = 200;
/** Uno por domingo, durante unos cuantos años. */
const MOST_SETLISTS = 2000;

const name = text(300);
/** Un nombre interno termina siendo parte del nombre de un archivo: no puede traer cualquier cosa. */
const id: Check = (value) => typeof value === "string" && /^[\w-]{1,40}$/.test(value);
const seconds = number(-60, SECONDS);
const kind = oneOf(
  ...([
    ...(["intro", "verse", "prechorus", "chorus"] as const),
    ...(["bridge", "interlude", "ending", "endless"] as const),
  ] satisfies SectionKind[]),
);
const color = maybe(oneOf(...Object.keys(COLORS)));
const key: Check = (value) => value === "" || (text(4)(value) && tonic(value as string) !== null);
const beatsPerBar = whole(1, 32);
const beatUnit = oneOf(1, 2, 4, 8, 16);
const bpm = number(10, 1000);

const track = shape<Track>({
  id: name,
  file: name,
  name,
  kind: text(30),
  on: flag,
  damaged: flag,
});
const leftOut = shape<LeftOut>({ name, reason: oneOf("silent", "unsupported", "unreadable") });
const tempo = shape<Tempo>({
  start: seconds,
  bpm,
  beatsPerBar,
  beatUnit,
  bars: number(0, MOST_BARS),
  endBpm: maybe(bpm),
});
const part = shape<Part>({
  bar: whole(0, MOST_BARS),
  name,
  kind,
  early: whole(0, 32),
  color,
});
const staged: Check = (value) => isStaged(value, LONGEST);
const order = list(either(isEndless, whole(0, LONGEST), staged), LONGEST, 1);
const variant = shape<Variant>({
  id,
  name,
  order,
  setlist: maybe(id),
  fresh: maybe(flag),
});
const line = shape<Line>({ text: text(2000), bar: whole(0, MOST_BARS) });
const spoken = shape<Spoken>({
  name: either(oneOf(null), name),
  color,
  said: list(shape<{ start: number; end: number }>({ start: seconds, end: seconds }), 1000),
});
const manner = shape<Manner>({ shift: whole(-6, 6), speed: number(SLOWEST, FASTEST) });

const row = shape<Row>({ text: text(2000), bars: maybe(list(name, 64)) });
const piece = shape<Piece>({
  name: text(100),
  rows: list(row, 500),
  each: maybe(whole(1, 64)),
  color,
});
const player = oneOf(
  ...([
    ...(["drums", "percussion", "bass", "acoustic"] as const),
    ...(["electric", "piano", "organ", "strings"] as const),
  ] satisfies BandTrack[]),
);
const score = shape<Score>({
  bpm,
  beatsPerBar,
  beatUnit,
  style: oneOf(...(["calm", "steady", "driving", "cumbia"] satisfies Style[])),
  band: list(player, 8, 1),
  each: maybe(whole(1, 64)),
  pieces: list(piece, 200, 1),
  order: list(shape<Turn>({ piece: whole(0, 200), strength: maybe(whole(1, 4)) }), 400, 1),
});

const medley = shape<Medley>({
  songs: list(shape<Donor>({ id, title: name, manner }), MOST_SONGS, 1),
  pieces: list(
    shape<MedleyPiece>({
      song: whole(0, MOST_SONGS),
      bar: whole(0, MOST_BARS),
      bars: whole(1, MOST_BARS),
    }),
    LONGEST,
    1,
  ),
});

const source = shape<Source>({
  name: text(1000),
  size: whole(1, Number.MAX_SAFE_INTEGER),
  at: whole(0, 1000),
  of: whole(1, 1000),
});

const recording = shape<Recording>({
  id,
  added: number(0, Number.MAX_SAFE_INTEGER),
  title: name,
  credits: name,
  key,
  otherKey: either(oneOf(null), key),
  sampleRate: oneOf(44_100, 48_000),
  sound: shape<Recording["sound"]>({ start: seconds, end: seconds, fades: seconds }),
  ends: maybe(shape<Ends>({ start: maybe(seconds), end: maybe(seconds), slowly: maybe(flag) })),
  tracks: list(track, MOST_TRACKS, 1),
  left: list(leftOut, MOST_TRACKS),
  tempo: list(tempo, MOST_BARS),
  tempoSource: oneOf("click", "music", "guess", "hand"),
  first: whole(-MOST_BARS, MOST_BARS),
  bars: whole(1, MOST_BARS),
  pickup: whole(0, 32),
  parts: list(part, LONGEST, 1),
  partsSource: oneOf("voice", "ear", "hand"),
  order: either(oneOf(null), order),
  others: maybe(list(variant, 200)),
  lines: list(line, 5000),
  chords: list(text(200), MOST_BARS),
  wave: list(number(0, 100), MOST_BARS * WAVE),
  spoken: list(spoken, 500),
  manner: maybe(manner),
  themes: maybe(list(text(LONGEST_THEME), MOST_THEMES)),
  hour: maybe(whole(0, 23)),
  source: maybe(source),
  score: maybe(score),
  medley: maybe(medley),
  split: maybe(oneOf(true)),
});

/** Que además de tener la forma de una canción, se pueda tocar. */
function makesSense(song: Recording): boolean {
  const { parts, bars, tracks, others = [] } = song;
  const inside = (order: Variant["order"] | null) =>
    order === null || order.every((item) => (partOf(item) ?? 0) < parts.length);
  const cut = parts.every(({ bar }, at) =>
    at === 0 ? bar === 0 : bar > (parts[at - 1] as Part).bar && bar < bars,
  );
  const different = new Set(tracks.map(({ id }) => id)).size === tracks.length;
  if (!cut || !different || ![song.order, ...others.map((one) => one.order)].every(inside)) {
    return false;
  }
  try {
    const { timeline } = toSong(song);
    if (song.medley?.pieces.some((piece) => !song.medley?.songs[piece.song])) return false;
    if (song.score) {
      if (song.score.order.some(({ piece }) => !song.score?.pieces[piece])) return false;
      toBand(song.score);
    }
    return Number.isFinite(timeline.length) && timeline.length > 0;
  } catch {
    return false;
  }
}

const attached = shape<Attached>({
  path: text(1000),
  size: whole(1, Number.MAX_SAFE_INTEGER),
  crc: whole(0, 0xffff_ffff),
});
/** Cada dato guardado aparte lo revisa quien lo usa. Acá, que no sea otra cosa ni algo enorme. */
const own: Check = (value) =>
  typeof value === "object" && value !== null && JSON.stringify(value).length < 200_000;
const copied = shape<CopiedSong>({
  recording,
  files: list(attached, MOST_TRACKS, 1),
  outlines: list(text(2_000_000), MOST_TRACKS, 1),
  own,
});
const isSong = (value: unknown): value is CopiedSong => {
  if (!copied(value)) return false;
  const { recording, files, outlines } = value;
  const each = recording.tracks.length;
  return files.length === each && outlines.length === each && makesSense(recording);
};

const common = { id, title: name, note: text(5000), pass: oneOf(...PASSES.map((p) => p.value)) };
const planned = shape<Planned>({ ...common, song: name, manner: maybe(manner), order: maybe(id) });
const moment = shape<Moment>({ what: isEndless, key, tempo: bpm, beatsPerBar, beatUnit });
const between = shape<Between>({ ...common, moment });
const isEntry = (value: unknown): value is Entry => planned(value) !== between(value);
const setlist = shape<Setlist>({
  id,
  added: number(0, Number.MAX_SAFE_INTEGER),
  name,
  date: (value) => typeof value === "string" && /^(\d{4}-\d\d-\d\d)?$/.test(value),
  entries: list(isEntry, MOST),
});

/** Hasta cinco segundos cada una. Dos bytes por muestra, y en base 64 cuatro letras cada tres. */
const word = shape<CopiedWord>({
  id: (value) => value !== "" && text(LONGEST_NAME)(value),
  samples: (value) =>
    text(5 * RATE * 2 * (4 / 3))(value) &&
    /^(?:[\w+/]{4})+(?:[\w+/]{2,3}={1,2})?$/.test(String(value)),
});
const isVoice = list(word, 300, 1);

/** Lee lo que dice la copia. Vino de otro equipo: si algo no es lo que tendría que ser, no se usa nada. */
export function readCopy(content: string): Copy {
  let found: Record<string, unknown>;
  try {
    found = JSON.parse(content) ?? {};
  } catch {
    throw new CopyError("damaged");
  }
  if (found.app !== APP) throw new CopyError("damaged");
  if (typeof found.version === "number" && found.version > VERSION) throw new CopyError("newer");
  const { songs, setlists, voice, made } = found;
  if (!list(isSong, MOST, 0)(songs) || !list(setlist, MOST_SETLISTS)(setlists)) {
    throw new CopyError("damaged");
  }
  if (voice !== undefined && !isVoice(voice)) throw new CopyError("damaged");
  if (!maybe(number(0, Number.MAX_SAFE_INTEGER))(made)) throw new CopyError("damaged");
  return {
    songs: songs as CopiedSong[],
    setlists: setlists as Setlist[],
    ...(voice !== undefined && { voice: voice as CopiedWord[] }),
    ...(made !== undefined && { made: made as number }),
  };
}

export function toBase64(bytes: Uint8Array): string {
  let characters = "";
  // De a pedazos: con todo junto, algunos navegadores no aceptan tantos números a la vez.
  for (let at = 0; at < bytes.length; at += 8192) {
    characters += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return btoa(characters);
}

export function fromBase64(content: string): Uint8Array<ArrayBuffer> {
  const characters = atob(content);
  const bytes = new Uint8Array(characters.length);
  // Una canción entera puede pasar por acá: uno por uno es diez veces más rápido que con `Uint8Array.from`.
  for (let at = 0; at < bytes.length; at++) bytes[at] = characters.charCodeAt(at);
  return bytes;
}

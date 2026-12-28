/**
 * La memoria que comparten los tres hilos.
 *
 * El motor (hilo de audio) pide y consume, el lector llena los buffers y la pantalla mira. Cada
 * casillero lo escribe uno solo, y el que cambia último es el que le avisa al otro.
 */

import type { Strokes } from "./strokes";

/** Dos platos: uno suena mientras el otro prepara el próximo salto. */
export const DECKS = 2;

/** Cuadros guardados por pista y por plato: unos tres segundos. */
export const CAPACITY = 131_072;

/** Casilleros de cada plato, en palabras de 32 bits. */
export const DECK_WORDS = 8;
export const WANT_GENERATION = 0;
export const WANT_ORIGIN = 1;
export const CONSUMED = 2;
export const HAVE_GENERATION = 3;
export const FILLED = 4;

/** Casilleros generales. */
export const WAKE = 16;
export const SEQUENCE = 17;
export const STATUS = 18;
export const STATUS_WORDS = 12;
/** Veces que el motor se cayó y hubo que levantarlo. */
export const CRASHES = STATUS + STATUS_WORDS;
/** Lo menos que llegó a haber guardado, en cuadros. */
export const LOWEST_MARGIN = CRASHES + 1;
const WORDS = LOWEST_MARGIN + 1;
/** La hora ocupa el doble, y tiene que empezar en un casillero par. */
const TIME_BYTES = Math.ceil(WORDS / 2) * 8;
const LEVELS_BYTES = TIME_BYTES + 8;

export interface SharedBuffers {
  control: ArrayBufferLike;
  audio: ArrayBufferLike;
  stems: number;
  outputs: number;
}

/** Lo que ocupa el audio de tantas pistas. Con 16 son unos 33 MB. */
export const audioBytes = (stems: number) => DECKS * stems * CAPACITY * 2 * 4;

/** Si a los hilos les toca hablarse por mensajes, porque no pueden compartir la memoria. */
export const apart = ({ control }: SharedBuffers) => control instanceof ArrayBuffer;

/** Izquierda y derecha: los medidores van por separado. */
export const SIDES = 2;
/** Lo que genera el motor, además de las pistas: el click y la voz. */
export const OWN = 2;

/**
 * Sin hilos aparte alcanza con memoria común: `Memory` permite elegirla. `audio` puede venir de otra
 * canción: el motor solo lee lo que el lector avisó que ya escribió.
 */
export function allocate(
  stems: number,
  outputs: number,
  Memory: new (bytes: number) => ArrayBufferLike = SharedArrayBuffer,
  audio: ArrayBufferLike = new Memory(audioBytes(stems)),
): SharedBuffers {
  const levels = (stems + OWN) * SIDES + outputs;
  const control = new Memory(LEVELS_BYTES + levels * 4);
  Atomics.store(new Int32Array(control), LOWEST_MARGIN, CAPACITY);
  new Int32Array(control, STATUS * 4, STATUS_WORDS).set(SILENT);
  return { control, audio, stems, outputs };
}

export const words = (buffers: SharedBuffers) => new Int32Array(buffers.control, 0, WORDS);
export const clock = (buffers: SharedBuffers) => new Float64Array(buffers.control, TIME_BYTES, 1);
export const meters = (buffers: SharedBuffers) => new Float32Array(buffers.control, LEVELS_BYTES);

export type Phase = "stopped" | "countIn" | "playing";
const PHASES: readonly Phase[] = ["stopped", "countIn", "playing"];

/** En qué anda el motor, visto desde la pantalla. */
export interface Status {
  phase: Phase;
  /** Cuadro de la canción. */
  position: number;
  /** Por dónde se entró. Hasta llegar ahí suena la cuenta, o lo que se adelanta de esa parte. */
  entry: number;
  /** Puede empezar a sonar ya. */
  ready: boolean;
  /** Salto pedido, y cuántos cuadros faltan si ya se sabe. */
  pending: { target: number; lead: number | null; looped: boolean } | null;
  /** A dónde se va a saltar después de entrar, si estaba pedido desde antes de frenar. */
  queued: number | null;
  /** Sección que se está repitiendo. */
  looping: number | null;
  /** Está bajando el volumen para terminar. */
  ending: boolean;
  /** Las pistas de la banda están bajas, o bajando. El click sigue. */
  lowered: boolean;
  /** Veces que faltó audio. */
  dropouts: number;
  /** Hora del reloj de audio a la que corresponde `position`. */
  time: number;
}

/** Si el motor ya dio alguna señal. */
export const started = (buffers: SharedBuffers) => Atomics.load(words(buffers), SEQUENCE) > 0;

const orNull = (value: number) => (value < 0 ? null : value);

/** En el orden en que los escribe el motor. */
type StatusWords = [
  phase: number,
  position: number,
  ready: number,
  target: number,
  lead: number,
  looped: number,
  looping: number,
  ending: number,
  dropouts: number,
  lowered: number,
  entry: number,
  queued: number,
];

/** Lo que vale hasta que el motor habla: ni salta, ni repite. Con ceros estaría repitiendo la primera parte. */
const SILENT = [0, 0, 0, -1, -1, 0, -1, 0, 0, 0, 0, -1] satisfies StatusWords;

/** Lee el estado, o `null` si justo se estaba escribiendo. */
export function readStatus(buffers: SharedBuffers): Status | null {
  const control = words(buffers);
  for (let attempt = 0; attempt < 8; attempt++) {
    const before = Atomics.load(control, SEQUENCE);
    if (before % 2 !== 0) continue;
    const [
      phase,
      position,
      ready,
      target,
      lead,
      looped,
      looping,
      ending,
      dropouts,
      lowered,
      entry,
      queued,
    ] = [...control.slice(STATUS, STATUS + STATUS_WORDS)] as StatusWords;
    const time = clock(buffers)[0] ?? 0;
    if (Atomics.load(control, SEQUENCE) !== before) continue;
    return {
      phase: PHASES[phase] ?? "stopped",
      position,
      entry,
      ready: ready === 1,
      pending: target < 0 ? null : { target, lead: orNull(lead), looped: looped === 1 },
      queued: orNull(queued),
      looping: orNull(looping),
      ending: ending === 1,
      lowered: lowered === 1,
      dropouts,
      time,
    };
  }
  return null;
}

/** Cuándo se hace un salto. El orden es el que espera el motor. */
export const WHEN = { now: 0, beat: 1, bar: 2, sectionEnd: 3 } as const;
export type When = keyof typeof WHEN;

/** Por qué canales de salida sale algo. */
export interface Route {
  left: number;
  right: number;
}

export type Command =
  | { type: "play" }
  | { type: "enter"; target: number; countIn: number; keep: boolean }
  | { type: "stop"; fade: number; rewind: boolean }
  | { type: "keepGoing" }
  | { type: "jump"; target: number; when: When }
  | { type: "cancelJump" }
  | { type: "loop"; section: number | null }
  | { type: "stem"; stem: number; gain: number; route: Route }
  | { type: "click"; gain: number; route: Route }
  | { type: "marking"; marking: Marking }
  /** El click propio. Sin ninguno, en su lugar suena el de siempre. */
  | { type: "strokes"; strokes: Strokes | null }
  /** Con todo parado, un compás de click para oír cómo quedó. */
  | { type: "tryClick" }
  /** El volumen general de la banda, y el de lo que orienta a los músicos. */
  | { type: "master"; band: number; guides: number }
  /** La voz que anuncia las partes. */
  | { type: "voice"; gain: number; route: Route }
  | { type: "role"; stem: number; role: Role }
  | { type: "band"; lowered: boolean; fade: number }
  /** La banda está baja, y tiene que volver justo cuando empiece otra parte. */
  | { type: "returnBand" }
  /** Hacerle caso a lo que cambia en cada parte, o dejar todo como en la mezcla. */
  | { type: "scenes"; on: boolean }
  /** La voz guía cuenta además de nombrar la parte, salvo en las que dicen otra cosa. */
  | { type: "counting"; on: boolean }
  /** Al empezar por el medio, la banda sube de a poco durante la cuenta. */
  | { type: "swell"; on: boolean }
  /** Dice por un canal por dónde va la canción, para las luces. */
  | { type: "timecode"; code: Timecode | null }
  /** Lo que estaba pedido para más adelante no va más. */
  | { type: "forget" };

/** Una orden para un instante exacto, en segundos del reloj de audio. */
export interface Timed {
  at: number;
  command: Command;
}

/**
 * Qué hace una pista además de sonar: es de la banda y se baja con ella, orienta a los músicos y sigue, o además
 * es la voz grabada que anuncia las partes. El orden es el que espera el motor.
 */
export const ROLES = ["band", "guide", "cues"] as const;
export type Role = (typeof ROLES)[number];

/** Cómo suena el click. El orden es el que espera el motor. */
export const SOUNDS = [
  ...(["beep", "soft", "digital", "wood", "sticks", "rim"] as const),
  ...(["claves", "cowbell", "bell", "clap", "shaker", "own"] as const),
] as const;
export type Sound = (typeof SOUNDS)[number];

/** Cuántas veces por segundo se dice la hora. El orden es el que espera el motor. */
export const PACES = ["24", "25", "29.97", "30"] as const;
export type Pace = (typeof PACES)[number];

/** Por dónde y cómo sale el código de tiempo. No le hace caso a ningún volumen. */
export interface Timecode {
  channel: number;
  pace: Pace;
  gain: number;
  /** A qué hora empieza la grabación. */
  hour: number;
}

/** Qué golpes marca el click, y cómo. */
export interface Marking {
  sound: Sound;
  /** El primero de cada compás suena distinto. */
  accent: boolean;
  /** Suena uno de cada tantos golpes. En la cuenta, todos. */
  every: number;
  /** En cuántas partes se divide cada golpe. */
  split: number;
}

export interface Beat {
  frame: number;
  downbeat: boolean;
}

/** Dónde empieza una sección, y cuántos cuadros antes ya se la oye. La última marca es el final. */
export interface Entry {
  start: number;
  early: number;
  /** A dónde vuelve cuando se repite, si no es a donde empieza. */
  again?: number;
  /** Desde dónde vuelve, si no es desde el final. */
  until?: number;
  /** Se repite sola hasta que la suelten. */
  hold?: boolean;
  /** Va sin click, salvo el compás de antes de salir. */
  quiet?: boolean;
  /** Después no viene lo mismo que en la grabación: la voz que traiga la canción anunciaría otra cosa. */
  turns?: boolean;
  /** Cuánto se oye cada pista mientras dura, comparado con la mezcla. Si no está, igual que ahí. */
  gains?: readonly number[];
  /** Cuántos cuadros después de empezar pasa a oírse así. Hasta ahí, como en la de antes. */
  late?: number;
  /** Cuántos tarda en llegar. */
  over?: number;
  /** Cómo la anuncia la voz guía, si no va como las demás. */
  tell?: Telling;
}

/** La voz guía nombra la parte y cuenta, solo la nombra o no dice nada. El orden es el que espera el motor. */
export const TELLINGS = ["count", "name", "nothing"] as const;
export type Telling = (typeof TELLINGS)[number];

/** Lo que sabe decir la voz que anuncia las partes, para una canción. */
export interface Speech {
  /** Una grabación por palabra, en un solo canal y con las muestras por segundo de la canción. */
  words: readonly Float32Array[];
  /** Las primeras son los números, desde el uno. */
  numbers: number;
  /** Con qué número termina cada una, o cero: después de «Verso dos» no se cuenta «dos». */
  ends: readonly number[];
  /** Cuadros que hay en cada una antes de lo que tiene que caer justo en el golpe. */
  lead: number;
  /** Con cuál se anuncia cada parte, en el orden de la canción. */
  names: readonly (number | null)[];
  /** Con cuál se dice la indicación de cada una, un compás antes que el nombre. */
  hints?: readonly (number | null)[];
}

/** Desde el cuadro `at`, la canción suena como lo que está grabado desde `from`. */
export interface Cut {
  at: number;
  from: number;
}

/** Lo que hace falta saber de una canción para tocarla. Todo en cuadros. */
export interface Timeline {
  sampleRate: number;
  length: number;
  beats: readonly Beat[];
  sections: readonly Entry[];
  /** De qué lugar de lo grabado sale cada tramo. Tal como se grabó, es uno solo. */
  cuts: readonly Cut[];
  /** Entre qué cuadros se va apagando lo que venía sonando, para seguir con otra cosa. */
  fades?: readonly { from: number; to: number }[];
  /** Desde acá se va apagando hasta el final, si la grabación no termina ahí. */
  fadeFrom: number;
}

/** En qué orden se toca lo grabado, como lo lee `open` del lado de Rust: de a pares. */
export function encodeOrder({ cuts, fades = [], fadeFrom, length }: Timeline): Int32Array {
  return Int32Array.from([
    ...[fadeFrom, length],
    ...[fades.length, 0],
    ...fades.flatMap(({ from, to }) => [from, to]),
    ...cuts.flatMap(({ at, from }) => [at, from]),
  ]);
}

/** Más allá del final de cualquier canción. */
const LAST = 2 ** 31 - 1;
/** Una parte que la voz no sabe nombrar, o que suena como dice la mezcla. */
const NONE = -1;
/** Una que no está grabada. Un cuadro negativo puede ser: es de antes de que empiece el archivo. */
const NOWHERE = -(2 ** 31);

/** Los avisos de cada parte, como los suma `load` del lado de Rust. */
const HOLD = 1;
const QUIET = 2;
const TURNS = 4;
const TAIL = 8;
const TELL = 16;

/**
 * Las marcas de la canción, como las lee `load` del lado de Rust. Con muchos tempos caen entre dos
 * cuadros: van al más cercano, que es lo mismo que hace `Deck.jump`.
 */
export function encodeMarks(
  timeline: Timeline,
  { names = [], hints = [] }: Partial<Pick<Speech, "names" | "hints">> = {},
): Int32Array {
  const { beats, sections } = timeline;
  const rows = rowsOf(sections);
  return Int32Array.from([
    ...beats.map(({ frame, downbeat }) => Math.round(frame) * 2 + Number(downbeat)),
    ...sections.flatMap(({ start, early, again = start, until = LAST, gains, ...is }, index) => [
      Math.round(start),
      Math.round(early),
      Math.round(again),
      Math.round(until),
      (is.hold ? HOLD : 0) +
        (is.quiet ? QUIET : 0) +
        (is.turns ? TURNS : 0) +
        (is.tell ? TELL * (TELLINGS.indexOf(is.tell) + 1) : 0) +
        (index === sections.length - 1 ? TAIL : 0),
      names[index] ?? NONE,
      rows.indexOf(rowOf(gains)),
      recordedAt(timeline, index),
      Math.round(is.late ?? 0),
      Math.round(is.over ?? 0),
      hints[index] ?? NONE,
    ]),
  ]);
}

/** En qué cuadro de los archivos empieza esa parte. Es lo que dice el código de tiempo. */
function recordedAt({ sections, cuts }: Timeline, index: number): number {
  const { start, hold } = sections[index] as Entry;
  // Lo que queda sonando después de una sin final tampoco es de la canción.
  const tail = index === sections.length - 1 && sections[index - 1]?.hold;
  const cut = cuts.findLast(({ at }) => at <= Math.round(start));
  return hold || tail || !cut ? NOWHERE : Math.round(cut.from + start - cut.at);
}

const rowOf = (gains: Entry["gains"]) => gains?.join(" ") ?? "";

/** Las distintas maneras en que cambian las partes, una sola vez cada una. */
const rowsOf = (sections: Timeline["sections"]) => [
  ...new Set(sections.flatMap(({ gains }) => (gains ? rowOf(gains) : []))),
];

/** Cuánto se oye cada pista en cada una de esas maneras, como lo lee `load` del lado de Rust. */
export const encodeGains = ({ sections }: Timeline): Float32Array =>
  Float32Array.from(rowsOf(sections).flatMap((row) => row.split(" ").map(Number)));

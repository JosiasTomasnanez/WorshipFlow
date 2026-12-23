/**
 * La memoria que comparten los tres hilos.
 *
 * El motor (hilo de audio) pide y consume, el lector llena los buffers y la pantalla mira. Cada
 * casillero lo escribe uno solo, y el que cambia último es el que le avisa al otro.
 */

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
  const levels = stems + 1 + outputs;
  const control = new Memory(LEVELS_BYTES + levels * 4);
  Atomics.store(new Int32Array(control), LOWEST_MARGIN, CAPACITY);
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
  | { type: "master"; gain: number }
  /** Una guía sigue sonando con la banda baja, igual que el click. */
  | { type: "guide"; stem: number }
  | { type: "band"; lowered: boolean; fade: number };

export interface Beat {
  frame: number;
  downbeat: boolean;
}

/** Dónde empieza una sección, y cuántos cuadros antes ya se la oye. La última marca es el final. */
export interface Entry {
  start: number;
  early: number;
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
  /** Desde acá se va apagando hasta el final, si la grabación no termina ahí. */
  fadeFrom: number;
}

/** En qué orden se toca lo grabado, como lo lee `open` del lado de Rust. */
export function encodeOrder({ cuts, fadeFrom, length }: Timeline): Int32Array {
  return Int32Array.from([fadeFrom, length, ...cuts.flatMap(({ at, from }) => [at, from])]);
}

/**
 * Las marcas de la canción, como las lee `load` del lado de Rust. Con muchos tempos caen entre dos
 * cuadros: van al más cercano, que es lo mismo que hace `Deck.jump`.
 */
export function encodeMarks({ beats, sections }: Timeline): Int32Array {
  return Int32Array.from([
    ...beats.map(({ frame, downbeat }) => Math.round(frame) * 2 + Number(downbeat)),
    ...sections.flatMap(({ start, early }) => [Math.round(start), Math.round(early)]),
  ]);
}

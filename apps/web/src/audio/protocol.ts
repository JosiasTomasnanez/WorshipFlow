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
export const STATUS_WORDS = 9;
/** Veces que el motor se cayó y hubo que levantarlo. */
export const CRASHES = 27;
/** Lo menos que llegó a haber guardado, en cuadros. */
export const LOWEST_MARGIN = 28;
const TIME_BYTES = 120;
const LEVELS_BYTES = 128;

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

export const words = (buffers: SharedBuffers) => new Int32Array(buffers.control, 0, 30);
export const clock = (buffers: SharedBuffers) => new Float64Array(buffers.control, TIME_BYTES, 1);
export const meters = (buffers: SharedBuffers) => new Float32Array(buffers.control, LEVELS_BYTES);

export type Phase = "stopped" | "countIn" | "playing";
const PHASES: readonly Phase[] = ["stopped", "countIn", "playing"];

/** En qué anda el motor, visto desde la pantalla. */
export interface Status {
  phase: Phase;
  /** Cuadro de la canción. */
  position: number;
  /** Puede empezar a sonar ya. */
  ready: boolean;
  /** Salto pedido, y cuántos cuadros faltan si ya se sabe. */
  pending: { target: number; lead: number | null; looped: boolean } | null;
  /** Sección que se está repitiendo. */
  looping: number | null;
  /** Está bajando el volumen para terminar. */
  ending: boolean;
  /** Veces que faltó audio. */
  dropouts: number;
  /** Hora del reloj de audio a la que corresponde `position`. */
  time: number;
}

const orNull = (value: number) => (value < 0 ? null : value);

/** Lee el estado, o `null` si justo se estaba escribiendo. */
export function readStatus(buffers: SharedBuffers): Status | null {
  const control = words(buffers);
  for (let attempt = 0; attempt < 8; attempt++) {
    const before = Atomics.load(control, SEQUENCE);
    if (before % 2 !== 0) continue;
    const [phase, position, ready, target, lead, looped, looping, ending, dropouts] = control.slice(
      STATUS,
      STATUS + STATUS_WORDS,
    ) as unknown as [number, number, number, number, number, number, number, number, number];
    const time = clock(buffers)[0] ?? 0;
    if (Atomics.load(control, SEQUENCE) !== before) continue;
    return {
      phase: PHASES[phase] ?? "stopped",
      position,
      ready: ready === 1,
      pending: target < 0 ? null : { target, lead: orNull(lead), looped: looped === 1 },
      looping: orNull(looping),
      ending: ending === 1,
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
  | { type: "play"; countIn: number }
  | { type: "stop"; fade: number; rewind: boolean }
  | { type: "jump"; target: number; when: When }
  | { type: "cancelJump" }
  | { type: "loop"; section: number | null }
  | { type: "stem"; stem: number; gain: number; route: Route }
  | { type: "click"; gain: number; route: Route };

export interface Beat {
  frame: number;
  downbeat: boolean;
}

/** Lo que el motor necesita saber de una canción. Todo en cuadros. */
export interface Timeline {
  sampleRate: number;
  length: number;
  beats: readonly Beat[];
  /** Dónde empieza cada sección. */
  sections: readonly number[];
}

/** Las marcas de la canción, como las lee `load` del lado de Rust. */
export function encodeMarks({ beats, sections }: Timeline): Int32Array {
  return Int32Array.from([
    ...beats.map(({ frame, downbeat }) => frame * 2 + Number(downbeat)),
    ...sections,
  ]);
}

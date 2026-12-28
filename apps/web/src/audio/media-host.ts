import type { Heard } from "../song/heard";
import {
  allocate,
  CAPACITY,
  CONSUMED,
  DECK_WORDS,
  FILLED,
  HAVE_GENERATION,
  type SharedBuffers,
  WANT_GENERATION,
  WANT_ORIGIN,
  words,
} from "./protocol";

/** Un archivo del equipo abierto para leer y escribir en cualquier punto. */
export interface OpenFile {
  getSize(): number;
  read(to: Uint8Array, options: { at: number }): number;
  write(from: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}

interface MediaExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  order(count: number): number;
  open(count: number, anyway: number): number;
  step(): number;
  stem_failed(stem: number): number;
  render_demo(stem: number, short: number): number;
  mail(bytes: number): number;
  list(which: number, numbers: number): number;
  list_length(which: number): number;
  intake(): number;
}

export type MediaProblem = "unsupported" | "damaged" | "unreadable";
const PROBLEMS: readonly MediaProblem[] = ["unsupported", "damaged", "unreadable"];

export class StemError extends Error {
  readonly stem: number;
  readonly problem: MediaProblem;

  constructor(stem: number, problem: MediaProblem) {
    super(`pista ${stem}: ${problem}`);
    this.stem = stem;
    this.problem = problem;
  }
}

/** Un corte entre dos golpes: el cuadro nuevo, de qué cuadro de la grabación sale, y lo que dura la unión. */
export type StretchCut = readonly [at: number, from: number, fade: number];

/** Qué hay grabado, para cambiarlo sin que se note. El ritmo va con sus cortes. */
export type Recorded = "notes" | "voices" | { rhythm: readonly StretchCut[] };

/** Quiénes tocan una canción armada con sus acordes. */
export type BandTrack =
  "drums" | "percussion" | "bass" | "acoustic" | "electric" | "piano" | "organ" | "strings";

/** Una canción para que la toque la banda. Está en `crates/wf-band/src/score.rs`. */
export interface BandScore {
  /** Negras por minuto, también en 6/8. */
  bpm: number;
  beatsPerBar: number;
  beatUnit: number;
  style: "calm" | "steady" | "driving" | "cumbia";
  parts: readonly {
    /** De 1, la más suave, a 4. */
    strength: number;
    /** Cada acorde y cuántos tiempos dura. */
    chords: readonly (readonly [name: string, beats: number])[];
  }[];
}

/** Un pedazo de una pista, y dónde va en la nueva. Todo en cuadros. Está en `crates/wf-medley`. */
export interface Joint {
  /** De qué archivo, por su lugar en la lista. */
  source: number;
  at: number;
  from: number;
  until: number;
  /** Cuánto antes de terminar empieza a apagarse. */
  fades: number;
  /** Cuánto más fuerte que en la grabación. */
  gain: number;
}

/** Una pista hecha con pedazos de otras. */
export interface Joining {
  rate: number;
  frames: number;
  pieces: readonly Joint[];
}

/** Cómo quedaron las pistas en que se separó una canción que vino entera. */
export interface Split {
  damaged: boolean;
  peaks: readonly number[];
}

/** Desde y hasta qué segundo. */
export type Moment = readonly [start: number, end: number];

/** Lo que se le puede pedir al cargar una canción, al rehacerla o al armarla, y lo que contesta. */
interface Intake {
  families: { ask: { files: readonly string[]; song: string | null }; reply: (string | null)[] };
  probe: { ask: object; reply: { rate: number; frames: number | null } };
  keep: {
    ask: { rate: number; guides: boolean };
    reply: { frames: number; damaged: boolean; peak: number };
  };
  small: { ask: { guides: boolean }; reply: null };
  piece: { ask: { from: number; frames: number }; reply: null };
  listen: { ask: { rate: number; together: boolean }; reply: Heard };
  names: {
    ask: { rate: number; said: readonly (readonly Moment[])[] };
    reply: readonly (string | null)[];
  };
  cuts: { ask: { files: number; speed: number }; reply: readonly StretchCut[] };
  change: { ask: { semitones: number; speed: number; has: Recorded }; reply: null };
  band: { ask: { score: BandScore; track: BandTrack }; reply: { frames: number; peak: number } };
  looks: { ask: object; reply: readonly number[] };
  hear: { ask: { which: number }; reply: null };
  share: { ask: { looks: number }; reply: Split };
  join: { ask: { files: number } & Joining; reply: { damaged: boolean; peak: number } };
}

export class IntakeError extends Error {
  readonly problem: MediaProblem | "unwritable" | "unknown";

  constructor(problem: IntakeError["problem"]) {
    super(`carga: ${problem}`);
    this.problem = problem;
  }
}

/** Adónde va a parar el audio que se prepara. */
export interface Delivery {
  /** Guarda audio de una pista desde la muestra `at` del buffer circular. */
  store(deck: number, stem: number, at: number, samples: Float32Array): void;
  /** Avisa hasta dónde hay audio, ya guardado en todas las pistas. */
  publish(deck: number, generation: number, filled: number): void;
}

/** Lo deja directamente donde lo lee el motor. */
function inPlace({ control, audio, stems }: SharedBuffers): Delivery {
  const decks = new Int32Array(control);
  const rings = new Float32Array(audio);
  const size = CAPACITY * 2;
  return {
    store(deck, stem, at, samples) {
      const start = (deck * stems + stem) * size;
      const fits = Math.min(samples.length, size - at);
      rings.set(samples.subarray(0, fits), start + at);
      rings.set(samples.subarray(fits), start);
    },
    publish(deck, generation, filled) {
      Atomics.store(decks, deck * DECK_WORDS + FILLED, filled);
      Atomics.store(decks, deck * DECK_WORDS + HAVE_GENERATION, generation);
    },
  };
}

/** Lee y guarda pistas. Corre en un hilo aparte: acá sí se puede esperar al disco. */
export class MediaHost {
  /** Por qué no se pudo escribir la última vez, como lo dijo el navegador. */
  refusal: unknown = null;
  /** Cuánto va del pedido que se está haciendo, de 0 a 1. */
  onProgress: ((part: number) => void) | null = null;
  #files: readonly OpenFile[];
  readonly #media: MediaExports;

  constructor(
    module: WebAssembly.Module,
    files: readonly OpenFile[],
    buffers = allocate(0, 0, ArrayBuffer),
    delivery = inPlace(buffers),
  ) {
    this.#files = files;
    const imports = {
      files: this.#storage(),
      rings: this.#rings(buffers, delivery),
      intake: { progress: (part: number) => this.onProgress?.(part) },
    };
    this.#media = new WebAssembly.Instance(module, imports).exports as MediaExports;
  }

  /** Sigue con otros archivos, sin empezar de cero. */
  turnTo(files: readonly OpenFile[]) {
    this.#files = files;
    this.refusal = null;
  }

  /**
   * Abre todas las pistas para reproducirlas en ese orden, o como se grabaron. Con `anyway`, las que no
   * sirvan van en silencio y se cuentan en `failedStems`.
   */
  open(order: Int32Array = new Int32Array(), anyway = false) {
    const at = this.#media.order(order.length);
    new Int32Array(this.#media.memory.buffer, at, order.length).set(order);
    const result = this.#media.open(this.#files.length, Number(anyway));
    if (result > 0) {
      const problem = PROBLEMS[(result % 10) - 1] ?? "unreadable";
      throw new StemError(Math.floor(result / 10) - 1, problem);
    }
  }

  /** Prepara un poco más de audio. Devuelve `false` si ya está todo lleno. */
  step(): boolean {
    return this.#media.step() === 1;
  }

  failedStems(): number[] {
    return this.#files.flatMap((_, stem) => (this.#media.stem_failed(stem) === 1 ? [stem] : []));
  }

  /** Genera una pista de la canción de ejemplo. Devuelve cuántos cuadros dura. */
  renderDemo(stem: number, short: boolean): number {
    const frames = this.#media.render_demo(stem, Number(short));
    if (frames === 0) throw new StemError(stem, "unreadable");
    return frames;
  }

  /** Lo que hace falta para cargar una canción. Los pedidos están en `crates/wf-wasm/media/src/intake.rs`. */
  intake<Kind extends keyof Intake>(
    type: Kind,
    request: Intake[Kind]["ask"],
    lists: readonly Float32Array[] = [],
  ): Intake[Kind]["reply"] {
    const { mail, list, intake, memory } = this.#media;
    for (const [which, numbers] of lists.entries()) {
      if (numbers.length === 0) continue;
      const at = list(which, numbers.length);
      new Float32Array(memory.buffer, at, numbers.length).set(numbers);
    }
    const text = new TextEncoder().encode(JSON.stringify({ type, ...request }));
    const at = mail(text.length);
    new Uint8Array(memory.buffer, at, text.length).set(text);
    const length = intake();
    // La memoria pudo haber crecido: la vista de antes ya no sirve.
    const answer = new Uint8Array(memory.buffer, mail(0), length);
    const reply = JSON.parse(new TextDecoder().decode(answer));
    if (reply.problem) throw new IntakeError(reply.problem);
    return reply[type] ?? null;
  }

  /** Lo que quedó calculado en una de las listas del último pedido. */
  list(which: number): Float32Array<ArrayBuffer> {
    const { list, list_length, memory } = this.#media;
    return new Float32Array(memory.buffer, list(which, 0), list_length(which)).slice();
  }

  /** El archivo puede fallar en cualquier momento, y eso nunca puede cortar el resto. */
  #storage() {
    const bytes = (at: number, length: number) =>
      new Uint8Array(this.#media.memory.buffer, at, length);
    const attempt = (action: () => number) => {
      try {
        return action();
      } catch {
        return -1;
      }
    };
    return {
      size: (file: number) =>
        Math.max(
          0,
          attempt(() => this.#files[file]?.getSize() ?? 0),
        ),
      read: (file: number, at: number, to: number, length: number) =>
        attempt(() => this.#files[file]?.read(bytes(to, length), { at }) ?? -1),
      write: (file: number, at: number, from: number, length: number) => {
        try {
          return this.#files[file]?.write(bytes(from, length), { at }) ?? -1;
        } catch (error) {
          this.refusal = error;
          return -1;
        }
      },
    };
  }

  #rings(buffers: SharedBuffers, delivery: Delivery) {
    const control = words(buffers);
    return {
      capacity: () => CAPACITY,
      wanted: (deck: number) => Atomics.load(control, deck * DECK_WORDS + WANT_GENERATION),
      origin: (deck: number) => Atomics.load(control, deck * DECK_WORDS + WANT_ORIGIN),
      consumed: (deck: number) => Atomics.load(control, deck * DECK_WORDS + CONSUMED),
      store: (deck: number, stem: number, at: number, from: number, samples: number) => {
        const source = new Float32Array(this.#media.memory.buffer, from, samples);
        delivery.store(deck, stem, (at * 2) % (CAPACITY * 2), source);
      },
      publish: (deck: number, generation: number, filled: number) => {
        delivery.publish(deck, generation, filled);
      },
    };
  }
}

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
  open(count: number): number;
  step(): number;
  stem_failed(stem: number): number;
  render_demo(stem: number, short: number): number;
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
  readonly #files: readonly OpenFile[];
  readonly #media: MediaExports;

  constructor(
    module: WebAssembly.Module,
    files: readonly OpenFile[],
    buffers = allocate(0, 0, ArrayBuffer),
    delivery = inPlace(buffers),
  ) {
    this.#files = files;
    const imports = { files: this.#storage(), rings: this.#rings(buffers, delivery) };
    this.#media = new WebAssembly.Instance(module, imports).exports as MediaExports;
  }

  /** Abre todas las pistas para reproducirlas en ese orden, o como se grabaron. */
  open(order: Int32Array = new Int32Array()) {
    const at = this.#media.order(order.length);
    new Int32Array(this.#media.memory.buffer, at, order.length).set(order);
    const result = this.#media.open(this.#files.length);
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

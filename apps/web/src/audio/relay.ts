/**
 * Cómo se entienden los hilos cuando el navegador no los deja compartir memoria, como pasa adentro
 * de otra app.
 *
 * Cada uno trabaja sobre su propia copia y le manda a los demás lo que él escribe: el motor avisa
 * qué necesita y en qué anda, y el lector manda el audio. Para el motor y para el lector es igual
 * que compartirla.
 */
import type { Delivery } from "./media-host";
import {
  audioBytes,
  CAPACITY,
  CONSUMED,
  DECK_WORDS,
  DECKS,
  FILLED,
  HAVE_GENERATION,
  LOWEST_MARGIN,
  SEQUENCE,
  type SharedBuffers,
  STATUS,
  WAKE,
  WANT_GENERATION,
  WANT_ORIGIN,
  words,
} from "./protocol";

/** Cada cuántos bloques el motor cuenta en qué anda. Son unos 12 milisegundos. */
const NEWS_EVERY = 4;
/** Y cada cuántos dice lo que ya usó: hay tres segundos guardados, no hay apuro. */
const ORDERS_EVERY = 8;
/** Mientras un paquete viaja se va llenando el otro. */
const PARCELS = 2;

/** Audio de todas las pistas, una atrás de la otra, o solo el aviso si no lleva nada. */
interface Parcel {
  deck: number;
  generation: number;
  filled: number;
  /** Dónde va en el buffer circular, en muestras. */
  at: number;
  audio: Float32Array<ArrayBuffer> | null;
}

/** Lo que el motor le manda al lector: lo que pide de cada plato, o un paquete ya vacío. */
type Order = Int32Array | Float32Array<ArrayBuffer>;

/** Si a estos hilos les toca hablarse por mensajes: la memoria del audio la tiene solo el motor. */
export const apart = ({ audio }: SharedBuffers) => audio.byteLength === 0;

/** Del lado del lector: junta lo que prepara y lo manda. */
export class Sender implements Delivery {
  readonly #port: MessagePort;
  readonly #control: Int32Array;
  readonly #stems: number;
  readonly #empty: Float32Array<ArrayBuffer>[] = [];
  #parcels = 0;
  #loading: { at: number; audio: Float32Array<ArrayBuffer> } | null = null;
  #wake: (() => void) | null = null;

  constructor(port: MessagePort, buffers: SharedBuffers) {
    this.#port = port;
    this.#control = words(buffers);
    this.#stems = buffers.stems;
    port.onmessage = ({ data }: MessageEvent<Order>) => {
      if (data instanceof Float32Array) this.#empty.push(data);
      else this.#note(data);
      this.#wake?.();
    };
  }

  /** Si hay un paquete vacío. Sin este freno, el hilo de audio recibiría todo de golpe. */
  get free(): boolean {
    return this.#empty.length > 0 || this.#parcels < PARCELS;
  }

  /** Espera noticias del motor, como mucho `patience` milisegundos. */
  news(patience: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, patience);
      this.#wake = () => {
        clearTimeout(timer);
        this.#wake = null;
        resolve();
      };
    });
  }

  store(_deck: number, stem: number, at: number, samples: Float32Array) {
    this.#loading ??= { at, audio: this.#take(samples.length * this.#stems) };
    this.#loading.audio.set(samples, stem * samples.length);
  }

  publish(deck: number, generation: number, filled: number) {
    const { at, audio } = this.#loading ?? { at: 0, audio: null };
    this.#loading = null;
    const parcel: Parcel = { deck, generation, filled, at, audio };
    this.#port.postMessage(parcel, audio ? [audio.buffer] : []);
  }

  close() {
    this.#port.close();
    this.#wake?.();
  }

  #take(size: number): Float32Array<ArrayBuffer> {
    const used = this.#empty.pop();
    if (used) return used;
    this.#parcels++;
    return new Float32Array(size);
  }

  /** Copia solo lo que escribe el motor: lo demás es de este lado. */
  #note(orders: Int32Array) {
    for (let deck = 0; deck < DECKS; deck++) {
      for (const word of [CONSUMED, WANT_ORIGIN, WANT_GENERATION]) {
        const at = deck * DECK_WORDS + word;
        this.#control[at] = orders[at] as number;
      }
    }
  }
}

/** La memoria de audio del último motor que cerró, para el próximo. */
let spare: ArrayBufferLike | null = null;

/** Del lado del motor: guarda el audio que llega y cuenta en qué anda. */
export class Receiver {
  readonly buffers: SharedBuffers;
  readonly #control: Int32Array;
  readonly #audio: Float32Array;
  readonly #screen: MessagePort;
  #reader: MessagePort | null = null;
  #heard = 0;
  #blocks = 0;

  constructor(buffers: SharedBuffers, screen: MessagePort) {
    const size = audioBytes(buffers.stems);
    const audio = spare && spare.byteLength >= size ? spare : new ArrayBuffer(size);
    spare = null;
    this.buffers = { ...buffers, audio };
    this.#control = words(buffers);
    this.#audio = new Float32Array(audio);
    this.#screen = screen;
  }

  /** Empieza a hablar con el lector. Lo que ya se había pedido sale ahora. */
  connect(reader: MessagePort) {
    this.#reader = reader;
    reader.onmessage = ({ data }: MessageEvent<Parcel>) => this.#unpack(data);
    this.#ask();
  }

  /** Va después de cada bloque. */
  tell() {
    const urgent = this.#control[WAKE] !== this.#heard;
    if (urgent || this.#blocks % ORDERS_EVERY === 0) this.#ask();
    if (this.#blocks++ % NEWS_EVERY === 0) {
      const news = this.buffers.control.slice(STATUS * 4) as ArrayBuffer;
      this.#screen.postMessage(news, [news]);
      this.#control[LOWEST_MARGIN] = CAPACITY;
    }
  }

  close() {
    this.#reader?.close();
    this.#reader = null;
    spare = this.buffers.audio;
  }

  #ask() {
    this.#heard = this.#control[WAKE] as number;
    const orders = this.#control.slice(0, DECKS * DECK_WORDS);
    this.#reader?.postMessage(orders, [orders.buffer]);
  }

  #unpack({ deck, generation, filled, at, audio }: Parcel) {
    if (audio) {
      const { stems } = this.buffers;
      const ring = CAPACITY * 2;
      const size = audio.length / stems;
      const first = Math.min(size, ring - at);
      for (let stem = 0; stem < stems; stem++) {
        const start = (deck * stems + stem) * ring;
        const from = stem * size;
        this.#audio.set(audio.subarray(from, from + first), start + at);
        this.#audio.set(audio.subarray(from + first, from + size), start);
      }
      this.#reader?.postMessage(audio, [audio.buffer]);
    }
    this.#control[deck * DECK_WORDS + FILLED] = filled;
    this.#control[deck * DECK_WORDS + HAVE_GENERATION] = generation;
  }
}

/** Del lado de la pantalla: pone al día su copia con lo que contó el motor. */
export function update(buffers: SharedBuffers, news: ArrayBuffer) {
  const control = words(buffers);
  // Lo menos que hubo guardado se junta acá hasta que alguien lo consulte.
  const lowest = control[LOWEST_MARGIN] as number;
  new Uint8Array(buffers.control, STATUS * 4).set(new Uint8Array(news));
  // Par, como cuando nadie está escribiendo.
  Atomics.add(control, SEQUENCE, 2);
  control[LOWEST_MARGIN] = Math.min(lowest, control[LOWEST_MARGIN] as number);
}

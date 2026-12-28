import { Deck } from "./deck";
import { download, within } from "./download";
import type { EngineSetup } from "./engine-host";
import { Media } from "./media";
import type { MediaNews } from "./media.worker";
import {
  allocate,
  apart,
  audioBytes,
  CAPACITY,
  type Command,
  CRASHES,
  encodeOrder,
  LOWEST_MARGIN,
  type SharedBuffers,
  type Speech,
  started,
  type Timeline,
  words,
} from "./protocol";
import { update } from "./relay";
import { keepSpare, takeSpare } from "./spare";
import wasmUrl from "./wasm/engine.wasm?url";
import type { Message, News } from "./worklet";
import workletUrl from "./worklet?worker&url";

export interface PlayerOptions {
  /** Se crea al tocar un botón: si no, el navegador no lo deja sonar. */
  context: AudioContext;
  timeline: Timeline;
  /** Nombre de cada pista en el almacenamiento del equipo. */
  files: readonly string[];
  /** Tocar igual si alguna pista no se puede leer. Va en silencio, y queda en `unreadable`. */
  anyway?: boolean | undefined;
  /** Para anunciar las partes. */
  speech?: Speech | undefined;
}

/** Cuánto se espera a que una canción termine de cerrarse, en milisegundos. */
const PATIENCE = 1000;
/** Y a que el motor dé la primera señal. Con todo bien tarda menos de una décima de segundo. */
const FIRST_SIGNAL = 8000;
/** Y a que arranque el sonido recién prendido. Si no, la pantalla avisa y ofrece «Volver a sonar». */
const WARM_UP = 5000;
/** Veces que se reemplaza al lector en un minuto. Si se sigue cayendo, no es mala suerte. */
const SPARE_READERS = 3;

let closing: Promise<unknown> = Promise.resolve();

/** Cuando terminó de cerrarse la última canción: recién ahí sus archivos quedan libres. */
export const settled = () => closing;

const equipped = new WeakMap<AudioContext, Promise<void>>();

/** Sin memoria compartida, la del audio la tiene el motor y a los demás les toca hablarle. */
const share = (stems: number, outputs: number) =>
  globalThis.crossOriginIsolated
    ? allocate(stems, outputs, SharedArrayBuffer, takeSpare(audioBytes(stems)))
    : allocate(stems, outputs, ArrayBuffer, new ArrayBuffer(0));

/** Le enseña a una salida de audio a usar el motor. Con una vez alcanza para todas sus canciones. */
function equip(context: AudioContext): Promise<void> {
  const known = equipped.get(context);
  if (known) return known;
  const added = within(context.audioWorklet.addModule(workletUrl));
  equipped.set(context, added);
  added.catch(() => equipped.delete(context));
  return added;
}

/** Suelta los archivos. Si el lector no contesta podría seguir escribiendo: su memoria no se usa. */
async function release(media: Media, buffers?: SharedBuffers) {
  const closed = media.ask({ type: "close" }).then(
    () => true,
    () => false,
  );
  const late = new Promise<boolean>((resolve) => setTimeout(resolve, PATIENCE, false));
  const free = await Promise.race([closed, late]);
  if (free && buffers && !apart(buffers)) keepSpare(buffers.audio);
  media.stop();
}

/** Pone al lector a llenar la memoria. Devuelve por dónde le va a hablar el motor, si hace falta. */
async function read(media: Media, options: PlayerOptions, buffers: SharedBuffers) {
  const { files, timeline, anyway = false } = options;
  const relay = apart(buffers) ? new MessageChannel() : null;
  const order = encodeOrder(timeline);
  await media.ask(
    { type: "play", files, order, anyway, buffers, relay: relay?.port1 },
    relay ? [relay.port1] : [],
  );
  return relay?.port2;
}

/** Reproduce pistas guardadas en el equipo, con un hilo para leer y otro para sonar. */
export class Player extends Deck {
  /** Lo que sale hacia los parlantes, por si hay que medirlo. */
  readonly output: AudioWorkletNode;
  readonly #options: PlayerOptions;
  readonly #buffers: SharedBuffers;
  readonly #control: Int32Array;
  #media: Media;
  /** Cuándo hubo que reemplazar al lector. */
  readonly #replaced: number[] = [];
  #broken: unknown = null;
  #closed = false;
  /** Por donde se va callado, hasta que avisa que se fue. */
  readonly #exit: GainNode;

  private constructor(
    options: PlayerOptions,
    output: AudioWorkletNode,
    media: Media,
    buffers: SharedBuffers,
  ) {
    super(options.context, options.timeline, buffers);
    this.speaks = options.speech !== undefined;
    this.output = output;
    this.#options = options;
    this.#media = media;
    this.#buffers = buffers;
    this.#control = words(buffers);
    this.#exit = new GainNode(options.context, { gain: 0 });
    output.onprocessorerror = () => this.#fail(new Error("el motor no arrancó"));
    output.port.onmessage = ({ data }: MessageEvent<News>) => {
      if (data === "dead") this.#fail(new Error("el motor se detuvo"));
      else if (data === "gone") this.#gone();
      else update(buffers, data);
    };
    media.onNews = (news) => this.#hear(news);
  }

  static async open(options: PlayerOptions): Promise<Player> {
    const { context, timeline, files, speech } = options;
    const media = await Media.start();
    let buffers: SharedBuffers | undefined;
    try {
      const [wasm] = await Promise.all([
        download(wasmUrl, (response) => response.arrayBuffer()),
        equip(context),
        closing,
      ]);
      const outputs = Math.max(2, context.destination.channelCount);
      buffers = share(files.length, outputs);
      const reader = await read(media, options, buffers);
      const setup: EngineSetup = { wasm, buffers, timeline, speech };
      const output = new AudioWorkletNode(context, "worshipflow", {
        numberOfInputs: 0,
        outputChannelCount: [outputs],
        processorOptions: setup,
      });
      output.connect(context.destination);
      const player = new Player(options, output, media, buffers);
      player.#introduce(reader);
      try {
        await player.#firstSignal();
      } catch (error) {
        player.#leave();
        throw error;
      }
      return player;
    } catch (error) {
      closing = Promise.all([closing, release(media, buffers)]);
      throw error;
    }
  }

  /** Veces que hubo que levantar de nuevo el motor o el lector. */
  crashes(): number {
    return (this.#control[CRASHES] ?? 0) + this.#replaced.length;
  }

  /** Lo menos que hubo guardado desde la última consulta, en segundos. */
  takeLowestMargin(): number {
    const lowest = Atomics.exchange(this.#control, LOWEST_MARGIN, CAPACITY);
    return lowest / this.timeline.sampleRate;
  }

  close() {
    this.#leave();
    closing = Promise.all([closing, release(this.#media, this.#buffers)]);
  }

  protected send(command: Command, at?: number) {
    this.#post(at === undefined ? command : { at, command });
  }

  #post(message: Message, handOver: Transferable[] = []) {
    this.output.port.postMessage(message, handOver);
  }

  /** Le dice al motor por dónde hablar con el lector, si no comparten memoria. */
  #introduce(reader: MessagePort | undefined) {
    if (reader) this.#post(reader, [reader]);
  }

  #leave() {
    this.#closed = true;
    this.output.disconnect();
    // Desconectado del todo, el navegador ya no lo llama: no se enteraría de que terminó, y quedaría en la memoria con
    // su lector. Son varios megas por canción.
    this.output.connect(this.#exit).connect(this.context.destination);
    this.#post("close");
  }

  #gone() {
    this.output.disconnect();
    this.#exit.disconnect();
    this.output.port.close();
  }

  /**
   * Una canción está lista cuando el motor contesta, no antes: si no pudo arrancar, tocar «Empezar» no
   * haría nada. Con el sonido frenado por el equipo no contesta, y está bien: se avisa en la pantalla. Pero
   * recién prendido puede tardar en arrancar, sobre todo en un iPhone, y eso no es que esté frenado.
   */
  async #firstSignal() {
    const { context } = this;
    const from = performance.now();
    let until = from + FIRST_SIGNAL;
    while (!this.#broken && !started(this.#buffers)) {
      const now = performance.now();
      if (context.state !== "running") {
        if (now > from + WARM_UP) break;
        until = now + FIRST_SIGNAL;
      } else if (now > until) throw new Error("el motor no contesta");
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    if (this.#broken) throw this.#broken;
  }

  #fail(error: unknown) {
    if (this.#closed || this.#broken) return;
    this.#broken = error;
    this.onFail?.(error);
  }

  #hear(news: MediaNews) {
    // Un lector nuevo empieza sin saber lo que le falló al anterior.
    if (news.news === "unreadable") {
      this.unreadable = [...new Set([...this.unreadable, ...news.stems])];
    } else void this.#replaceReader(news.detail);
  }

  /** Hay unos segundos de audio guardado: si otro lector llega a tiempo, no se nota. */
  async #replaceReader(detail: string) {
    const now = performance.now();
    if (this.#closed || this.#broken) return;
    if (this.#replaced.filter((time) => now - time < 60_000).length >= SPARE_READERS) {
      return this.#fail(new Error(`el lector se detuvo: ${detail}`));
    }
    this.#replaced.push(now);
    this.#media.stop();
    try {
      const media = await Media.start();
      this.#media = media;
      media.onNews = (news) => this.#hear(news);
      if (!this.#closed) this.#introduce(await read(media, this.#options, this.#buffers));
      // Se cerró la canción mientras tanto.
      if (this.#closed) media.stop();
    } catch (error) {
      this.#fail(error);
    }
  }
}

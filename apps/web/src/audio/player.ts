import { Deck } from "./deck";
import type { EngineSetup } from "./engine-host";
import { Media } from "./media";
import {
  allocate,
  audioBytes,
  CAPACITY,
  type Command,
  CRASHES,
  encodeOrder,
  LOWEST_MARGIN,
  type SharedBuffers,
  type Timeline,
  words,
} from "./protocol";
import { apart, update } from "./relay";
import wasmUrl from "./wasm/engine.wasm?url";
import type { Message } from "./worklet";
import workletUrl from "./worklet?worker&url";

export interface PlayerOptions {
  /** Se crea al tocar un botón: si no, el navegador no lo deja sonar. */
  context: AudioContext;
  timeline: Timeline;
  /** Nombre de cada pista en el almacenamiento del equipo. */
  files: readonly string[];
}

/** Cuánto se espera a que una canción termine de cerrarse, en milisegundos. */
const PATIENCE = 1000;

/**
 * La memoria de audio de la última canción cerrada, para la próxima. El navegador puede tardar
 * muchos minutos en liberarla: pidiendo otra cada vez, un celular chico se queda sin lugar a mitad
 * del repertorio.
 */
let spare: ArrayBufferLike | null = null;
let closing: Promise<unknown> = Promise.resolve();

function takeSpare(stems: number): ArrayBufferLike | undefined {
  if (!spare || spare.byteLength < audioBytes(stems)) return;
  const taken = spare;
  spare = null;
  return taken;
}

const equipped = new WeakMap<AudioContext, Promise<void>>();

/** Sin memoria compartida, la del audio la tiene el motor y a los demás les toca hablarle. */
const share = (stems: number, outputs: number) =>
  globalThis.crossOriginIsolated
    ? allocate(stems, outputs, SharedArrayBuffer, takeSpare(stems))
    : allocate(stems, outputs, ArrayBuffer, new ArrayBuffer(0));

/** Le enseña a una salida de audio a usar el motor. Con una vez alcanza para todas sus canciones. */
function equip(context: AudioContext): Promise<void> {
  const known = equipped.get(context);
  if (known) return known;
  const added = context.audioWorklet.addModule(workletUrl);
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
  if (free && buffers && !apart(buffers)) spare = buffers.audio;
  media.stop();
}

/** Reproduce pistas guardadas en el equipo, con un hilo para leer y otro para sonar. */
export class Player extends Deck {
  /** Lo que sale hacia los parlantes, por si hay que medirlo. */
  readonly output: AudioWorkletNode;
  readonly #media: Media;
  readonly #buffers: SharedBuffers;
  readonly #control: Int32Array;

  private constructor(
    { context, timeline }: PlayerOptions,
    output: AudioWorkletNode,
    media: Media,
    buffers: SharedBuffers,
  ) {
    super(context, timeline, buffers);
    this.output = output;
    this.#media = media;
    this.#buffers = buffers;
    this.#control = words(buffers);
  }

  static async open(options: PlayerOptions): Promise<Player> {
    const { context, timeline, files } = options;
    const media = await Media.start();
    let buffers: SharedBuffers | undefined;
    try {
      const [wasm] = await Promise.all([
        fetch(wasmUrl).then((response) => response.arrayBuffer()),
        equip(context),
        closing,
      ]);
      const outputs = Math.max(2, context.destination.channelCount);
      buffers = share(files.length, outputs);
      const relay = apart(buffers) ? new MessageChannel() : null;
      await media.ask(
        { type: "play", files, order: encodeOrder(timeline), buffers, relay: relay?.port1 },
        relay ? [relay.port1] : [],
      );
      const setup: EngineSetup = { wasm, buffers, timeline };
      const output = new AudioWorkletNode(context, "worshipflow", {
        numberOfInputs: 0,
        outputChannelCount: [outputs],
        processorOptions: setup,
      });
      output.connect(context.destination);
      const player = new Player(options, output, media, buffers);
      if (relay) player.#listen(relay.port2);
      return player;
    } catch (error) {
      closing = Promise.all([closing, release(media, buffers)]);
      throw error;
    }
  }

  /** Veces que hubo que levantar el motor de nuevo. */
  crashes(): number {
    return this.#control[CRASHES] ?? 0;
  }

  /** Lo menos que hubo guardado desde la última consulta, en segundos. */
  takeLowestMargin(): number {
    const lowest = Atomics.exchange(this.#control, LOWEST_MARGIN, CAPACITY);
    return lowest / this.timeline.sampleRate;
  }

  failedStems(): Promise<number[]> {
    return this.#media.ask({ type: "failedStems" });
  }

  close() {
    this.#post("close");
    this.output.disconnect();
    closing = Promise.all([closing, release(this.#media, this.#buffers)]);
  }

  protected send(command: Command) {
    this.#post(command);
  }

  #post(message: Message, handOver: Transferable[] = []) {
    this.output.port.postMessage(message, handOver);
  }

  /** Presenta al motor con el lector, y se entera por mensajes de en qué anda. */
  #listen(reader: MessagePort) {
    this.output.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) =>
      update(this.#buffers, data);
    this.#post(reader, [reader]);
  }
}

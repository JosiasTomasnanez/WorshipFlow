import { Deck } from "./deck";
import type { EngineSetup } from "./engine-host";
import { Media } from "./media";
import {
  allocate,
  CAPACITY,
  type Command,
  CRASHES,
  LOWEST_MARGIN,
  type SharedBuffers,
  type Timeline,
  words,
} from "./protocol";
import wasmUrl from "./wasm/engine.wasm?url";
import workletUrl from "./worklet?worker&url";

export interface PlayerOptions {
  /** Se crea al tocar un botón: si no, el navegador no lo deja sonar. */
  context: AudioContext;
  timeline: Timeline;
  /** Nombre de cada pista en el almacenamiento del equipo. */
  files: readonly string[];
}

/** Reproduce pistas guardadas en el equipo, con un hilo para leer y otro para sonar. */
export class Player extends Deck {
  /** Lo que sale hacia los parlantes, por si hay que medirlo. */
  readonly output: AudioWorkletNode;
  readonly #media: Media;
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
    this.#control = words(buffers);
  }

  static async open(options: PlayerOptions): Promise<Player> {
    const { context, timeline, files } = options;
    const [wasm, media] = await Promise.all([
      fetch(wasmUrl).then((response) => response.arrayBuffer()),
      Media.start(),
      context.audioWorklet.addModule(workletUrl),
    ]);
    try {
      const outputs = Math.max(2, context.destination.channelCount);
      const buffers = allocate(files.length, outputs);
      await media.ask({ type: "play", files, buffers });
      const setup: EngineSetup = { wasm, buffers, timeline };
      const output = new AudioWorkletNode(context, "worshipflow", {
        numberOfInputs: 0,
        outputChannelCount: [outputs],
        processorOptions: setup,
      });
      output.connect(context.destination);
      return new Player(options, output, media, buffers);
    } catch (error) {
      media.stop();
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
    this.output.port.postMessage("close");
    this.output.disconnect();
    void this.#media.ask({ type: "close" }).finally(() => this.#media.stop());
  }

  protected send(command: Command) {
    this.output.port.postMessage(command);
  }
}

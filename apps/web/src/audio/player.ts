import type { EngineSetup } from "./engine-host";
import { Media } from "./media";
import {
  allocate,
  CAPACITY,
  type Command,
  CRASHES,
  LOWEST_MARGIN,
  meters,
  type Route,
  readStatus,
  type SharedBuffers,
  type Status,
  type Timeline,
  type When,
  words,
} from "./protocol";
import wasmUrl from "./wasm/engine.wasm?url";
import workletUrl from "./worklet?worker&url";

export const STEREO: Route = { left: 0, right: 1 };
export const LEFT: Route = { left: 0, right: 0 };
export const RIGHT: Route = { left: 1, right: 1 };

export interface PlayerOptions {
  /** Se crea al tocar un botón: si no, el navegador no lo deja sonar. */
  context: AudioContext;
  timeline: Timeline;
  /** Nombre de cada pista en el almacenamiento del equipo. */
  files: readonly string[];
}

/**
 * Prepara la salida de audio. Hay que llamarla directamente desde el toque en un botón, sin
 * esperar nada antes, y con la frecuencia de la canción: así no hay que convertir las pistas.
 */
export function openAudio(sampleRate: number): AudioContext {
  // En iPhone, sin esto la llave de silencio del costado también calla las pistas.
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
  const context = new AudioContext({ sampleRate, latencyHint: "interactive" });
  void context.resume();
  return context;
}

/** Una canción lista para sonar. */
export class Player {
  readonly context: AudioContext;
  /** Lo que sale hacia los parlantes, por si hay que medirlo. */
  readonly output: AudioWorkletNode;
  readonly stems: number;
  readonly timeline: Timeline;
  readonly #media: Media;
  readonly #buffers: SharedBuffers;
  readonly #control: Int32Array;
  readonly #meters: Float32Array;
  #status: Status;

  private constructor(
    { context, timeline, files }: PlayerOptions,
    output: AudioWorkletNode,
    media: Media,
    buffers: SharedBuffers,
  ) {
    this.context = context;
    this.timeline = timeline;
    this.stems = files.length;
    this.output = output;
    this.#media = media;
    this.#buffers = buffers;
    this.#control = words(buffers);
    this.#meters = meters(buffers);
    this.#status = readStatus(buffers) as Status;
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

  play(countIn = 0) {
    this.#send({ type: "play", countIn });
  }

  /** Baja el volumen en `fade` segundos y se detiene donde está, o vuelve al principio. */
  stop(fade = 0.05, rewind = false) {
    const frames = Math.round(fade * this.timeline.sampleRate);
    this.#send({ type: "stop", fade: frames, rewind });
  }

  jump(target: number, when: When = "bar") {
    this.#send({ type: "jump", target: Math.round(target), when });
  }

  cancelJump() {
    this.#send({ type: "cancelJump" });
  }

  repeat(section: number | null) {
    this.#send({ type: "loop", section });
  }

  setStem(stem: number, gain: number, route = STEREO) {
    this.#send({ type: "stem", stem, gain, route });
  }

  setClick(gain: number, route = STEREO) {
    this.#send({ type: "click", gain, route });
  }

  status(): Status {
    this.#status = readStatus(this.#buffers) ?? this.#status;
    return this.#status;
  }

  /** Cuadro que se está oyendo ahora mismo, que es un poco anterior al que se está calculando. */
  heardPosition(): number {
    const { phase, position, time } = this.status();
    if (phase === "stopped") return position;
    const { context, timeline } = this;
    const delay = (context.outputLatency || context.baseLatency || 0) + time - context.currentTime;
    return position - Math.max(0, delay) * timeline.sampleRate;
  }

  stemLevel(stem: number): number {
    return this.#meters[stem] ?? 0;
  }

  clickLevel(): number {
    return this.#meters[this.stems] ?? 0;
  }

  outputLevel(channel: number): number {
    return this.#meters[this.stems + 1 + channel] ?? 0;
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

  /** Suelta los archivos y los hilos. La salida de audio la cierra quien la abrió. */
  close() {
    this.output.port.postMessage("close");
    this.output.disconnect();
    void this.#media.ask({ type: "close" }).finally(() => this.#media.stop());
  }

  #send(command: Command) {
    this.output.port.postMessage(command);
  }
}

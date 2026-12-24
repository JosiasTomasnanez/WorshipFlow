import {
  type Command,
  type Marking,
  meters,
  type Route,
  readStatus,
  type SharedBuffers,
  SIDES,
  type Status,
  type Timeline,
  type When,
} from "./protocol";

export const STEREO: Route = { left: 0, right: 1 };
export const LEFT: Route = { left: 0, right: 0 };
export const RIGHT: Route = { left: 1, right: 1 };

/** Una canción lista para sonar, vista desde la pantalla. */
export abstract class Deck {
  /** Dejó de funcionar y no hay forma de que siga. */
  onFail: ((error: unknown) => void) | null = null;
  /** Pistas que no se pudieron leer, enteras o en parte. En su lugar hay silencio. */
  unreadable: readonly number[] = [];
  readonly context: AudioContext;
  readonly timeline: Timeline;
  readonly stems: number;
  readonly #buffers: SharedBuffers;
  readonly #meters: Float32Array;
  #status: Status;

  constructor(context: AudioContext, timeline: Timeline, buffers: SharedBuffers) {
    this.context = context;
    this.timeline = timeline;
    this.stems = buffers.stems;
    this.#buffers = buffers;
    this.#meters = meters(buffers);
    this.#status = readStatus(buffers) as Status;
  }

  /** Le pasa una orden al motor. */
  protected abstract send(command: Command): void;

  /** Suelta los archivos y los hilos. La salida de audio la cierra quien la abrió. */
  abstract close(): void;

  play() {
    this.send({ type: "play" });
  }

  /**
   * Cuenta `countIn` golpes y entra por `target`. Si algo todavía suena, primero se calla. Con `keep`
   * vuelve todo como estaba al frenar: lo que se repetía, el salto pedido y la banda baja.
   */
  enter(target: number, countIn: number, keep = false) {
    this.send({ type: "enter", target: Math.round(target), countIn, keep });
  }

  /** Baja el volumen en `fade` segundos y se detiene donde está, o vuelve al principio. */
  stop(fade = 0.05, rewind = false) {
    const frames = Math.round(fade * this.timeline.sampleRate);
    this.send({ type: "stop", fade: frames, rewind });
  }

  /** Se arrepintió de terminar. Si ya terminó, no hace nada. */
  keepGoing() {
    this.send({ type: "keepGoing" });
  }

  jump(target: number, when: When = "bar") {
    this.send({ type: "jump", target: Math.round(target), when });
  }

  cancelJump() {
    this.send({ type: "cancelJump" });
  }

  repeat(section: number | null) {
    this.send({ type: "loop", section });
  }

  /** Baja la banda en `fade` segundos, o la vuelve a subir. La canción sigue, y el click también. */
  lowerBand(lowered: boolean, fade: number) {
    const frames = Math.round(fade * this.timeline.sampleRate);
    this.send({ type: "band", lowered, fade: frames });
  }

  /** Si está baja, vuelve justo cuando empiece otra parte: la que sigue, o a la que se salte. */
  returnBand() {
    this.send({ type: "returnBand" });
  }

  /** Marca una pista como guía: sigue sonando con la banda baja. */
  setGuide(stem: number) {
    this.send({ type: "guide", stem });
  }

  /** El volumen general de la banda, y el del click y las guías. */
  setMaster(band: number, guides = band) {
    this.send({ type: "master", band, guides });
  }

  setStem(stem: number, gain: number, route = STEREO) {
    this.send({ type: "stem", stem, gain, route });
  }

  setClick(gain: number, route = STEREO) {
    this.send({ type: "click", gain, route });
  }

  /** Cómo suena el click y qué golpes marca. Se puede cambiar sonando. */
  setMarking(marking: Marking) {
    this.send({ type: "marking", marking });
  }

  /** Con todo parado, hace oír un compás de click. No mueve la canción. */
  tryClick() {
    this.send({ type: "tryClick" });
  }

  status(): Status {
    this.#status = readStatus(this.#buffers) ?? this.#status;
    return this.#status;
  }

  /**
   * Cuadro que se está oyendo ahora, un poco anterior al que se está calculando. La diferencia es lo
   * que tarda el sonido en salir por el parlante: con Bluetooth puede ser mucho.
   */
  heardPosition(): number {
    const { context } = this;
    const { phase, position, time } = this.status();
    if (phase === "stopped") return position;
    const delay = (context.outputLatency || context.baseLatency || 0) + time - context.currentTime;
    return position - Math.max(0, delay) * this.timeline.sampleRate;
  }

  /** Cuánto manda una pista a un lado, sin contar el volumen general. */
  stemLevel(stem: number, side: number): number {
    return this.#meters[stem * SIDES + side] ?? 0;
  }

  clickLevel(side: number): number {
    return this.stemLevel(this.stems, side);
  }

  outputLevel(channel: number): number {
    return this.stemLevel(this.stems + 1, channel);
  }
}

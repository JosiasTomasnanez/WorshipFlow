import {
  type Command,
  type Marking,
  meters,
  OWN,
  type Role,
  type Route,
  readStatus,
  type SharedBuffers,
  SIDES,
  type Status,
  type Timecode,
  type Timeline,
  type When,
} from "./protocol";
import type { Strokes } from "./strokes";

/** Cuánto pueden diferir las dos maneras de saber qué se está oyendo, en segundos. */
const SLACK = 0.02;

export const STEREO: Route = { left: 0, right: 1 };
export const LEFT: Route = { left: 0, right: 0 };
export const RIGHT: Route = { left: 1, right: 1 };

/** Una canción lista para sonar, vista desde la pantalla. */
export abstract class Deck {
  /** Dejó de funcionar y no hay forma de que siga. */
  onFail: ((error: unknown) => void) | null = null;
  /** Pistas que no se pudieron leer, enteras o en parte. En su lugar hay silencio. */
  unreadable: readonly number[] = [];
  /** Tiene la voz con la que la app anuncia las partes. */
  speaks = false;
  readonly context: AudioContext;
  readonly timeline: Timeline;
  readonly stems: number;
  readonly #buffers: SharedBuffers;
  readonly #meters: Float32Array;
  #status: Status;
  /** Por qué canal sale el código de tiempo. */
  #coded: number | null = null;

  constructor(context: AudioContext, timeline: Timeline, buffers: SharedBuffers) {
    this.context = context;
    this.timeline = timeline;
    this.stems = buffers.stems;
    this.#buffers = buffers;
    this.#meters = meters(buffers);
    this.#status = readStatus(buffers) as Status;
  }

  /** Le pasa una orden al motor. Con `at`, para cuando el reloj de audio llegue ahí. */
  protected abstract send(command: Command, at?: number): void;

  /** Suelta los archivos y los hilos. La salida de audio la cierra quien la abrió. */
  abstract close(): void;

  /** Segundos que tarda en entrar cuando está lista: el fundido con el que empieza. */
  get runUp(): number {
    const { sampleRate } = this.timeline;
    return Math.floor(sampleRate / 100) / sampleRate;
  }

  /** Deja pedido algo para un instante exacto, en segundos del reloj de audio. */
  schedule(at: number, command: Command) {
    this.send(command, at);
  }

  /** Lo que se había dejado pedido no va más. */
  forget() {
    this.send({ type: "forget" });
  }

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

  /** Si la voz guía cuenta además de nombrar la parte que viene. */
  setCounting(on: boolean) {
    this.send({ type: "counting", on });
  }

  /** Si al empezar por el medio la banda sube de a poco debajo de la cuenta. Va antes de empezar. */
  setSwell(on: boolean) {
    this.send({ type: "swell", on });
  }

  /** Le hace caso a lo que cambia en cada parte, o deja todo como en la mezcla. */
  followScenes(on: boolean) {
    this.send({ type: "scenes", on });
  }

  setRole(stem: number, role: Role) {
    this.send({ type: "role", stem, role });
  }

  /** El volumen general de la banda, y el del click y las voces que orientan. */
  setMaster(band: number, guides = band) {
    this.send({ type: "master", band, guides });
  }

  setStem(stem: number, gain: number, route = STEREO) {
    this.send({ type: "stem", stem, gain, route: this.#fit(route) });
  }

  setClick(gain: number, route = STEREO) {
    this.send({ type: "click", gain, route: this.#fit(route) });
  }

  /** La voz que anuncia las partes. */
  setVoice(gain: number, route = STEREO) {
    this.send({ type: "voice", gain, route: this.#fit(route) });
  }

  /** El código de tiempo para las luces. Con `null` no sale por ningún canal. */
  setTimecode(code: Timecode | null) {
    this.#coded = code?.channel ?? null;
    this.send({ type: "timecode", code });
  }

  /** Si desenchufaron la consola justo antes de empezar, que salga por los dos que quedan: callado sería peor. */
  #fit(route: Route): Route {
    if (route.left < this.#buffers.outputs && route.right < this.#buffers.outputs) return route;
    return { left: route.left % 2, right: route.right % 2 };
  }

  /** Cómo suena el click y qué golpes marca. Se puede cambiar sonando. */
  setMarking(marking: Marking) {
    this.send({ type: "marking", marking });
  }

  /** Con qué suena el click propio. */
  setStrokes(strokes: Strokes | null) {
    this.send({ type: "strokes", strokes });
  }

  /** Con todo parado, hace oír un compás de click. No mueve la canción. */
  tryClick() {
    this.send({ type: "tryClick" });
  }

  status(): Status {
    this.#status = readStatus(this.#buffers) ?? this.#status;
    return this.#status;
  }

  /** Cuándo le toca a ese cuadro, en segundos del reloj de audio, si todo sigue como va. */
  timeOf(frame: number): number {
    const { position, time } = this.status();
    return time + (frame - position) / this.timeline.sampleRate;
  }

  /**
   * Hasta dónde ya salió por el parlante, en segundos del reloj de audio. Va un poco atrás de lo que se
   * está calculando: con Bluetooth puede ser mucho.
   */
  heardTime(): number {
    const { context } = this;
    const { currentTime, outputLatency, baseLatency = 0 } = context;
    const rough = currentTime - (outputLatency || baseLatency);
    const { contextTime = 0, performanceTime = 0 } = context.getOutputTimestamp?.() ?? {};
    // El sonido se calcula de a tandas, y el reloj avanza a los saltos. La marca del navegador va pareja, pero
    // no todos la llevan bien: vale solo si dice casi lo mismo.
    const exact = contextTime + (performance.now() - performanceTime) / 1000;
    const ahead = rough - exact;
    const fits = performanceTime > 0 && ahead > -SLACK && ahead < baseLatency + SLACK;
    return fits ? exact : rough;
  }

  /** Cuadro que se oye en ese instante del reloj de audio. Sin decir cuál, ahora. */
  heardPosition(at = this.heardTime()): number {
    const { phase, position, time } = this.status();
    if (phase === "stopped") return position;
    return position - Math.max(0, time - at) * this.timeline.sampleRate;
  }

  /** Cuánto manda una pista a un lado, sin contar el volumen general. */
  stemLevel(stem: number, side: number): number {
    return this.#meters[stem * SIDES + side] ?? 0;
  }

  clickLevel(side: number): number {
    return this.stemLevel(this.stems, side);
  }

  voiceLevel(side: number): number {
    return this.stemLevel(this.stems + 1, side);
  }

  /** Lo más fuerte que sale de ese lado. Con una consola de muchos canales, en cualquiera de sus pares. */
  outputLevel(side: number): number {
    let most = 0;
    for (let channel = side; channel < this.#buffers.outputs; channel += SIDES) {
      // No es música: suena siempre igual de fuerte.
      if (channel === this.#coded) continue;
      most = Math.max(most, this.stemLevel(this.stems + OWN, channel));
    }
    return most;
  }
}

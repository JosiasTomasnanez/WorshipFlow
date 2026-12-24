import { STEREO } from "./deck";
import type { Route } from "./protocol";

const NOTES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Notas sobre la fundamental, en semitonos, con su volumen. Sin tercera: sirve en mayor y menor. */
const VOICES: readonly [semitones: number, level: number][] = [
  [-12, 0.5],
  [0, 0.8],
  [7, 0.6],
  [12, 0.5],
  [14, 0.22],
  [19, 0.25],
];

/** "F#m" y "Gb" dan la misma nota: 6. Si no se sabe el tono, ninguna: podría chocar con la canción. */
export function tonic(key: string): number | null {
  const [, note, accidental] = /^([A-G])([#b]?)/.exec(key) ?? [];
  if (!note) return null;
  const shift = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  return ((NOTES[note] ?? 0) + shift + 12) % 12;
}

/**
 * Colchón de sonido en el tono de la canción.
 *
 * Tapa los silencios: entre canciones, durante una oración o cuando la banda se pierde. No depende
 * de ningún archivo, así que siempre está listo.
 */
export class Pad {
  /** Se prendió a mano: no se va cuando entra la banda. */
  held = false;
  /** Se prendió solo, porque así va la canción: también se va solo. */
  auto = false;
  /** Es lo único que hay: tiene que oírse aunque en la mezcla esté callado. */
  loud = false;
  /** El tono de la canción en la que se lo prendió. Puede quedar sonando hasta la que sigue. */
  key = "";
  readonly #context: AudioContext;
  readonly #level: GainNode;
  /** Un camino por cada forma de salir: a los dos lados, solo izquierda y solo derecha. */
  readonly #ways: { stereo: GainNode; left: GainNode; right: GainNode };
  readonly #space: ConvolverNode;
  readonly #meter: AnalyserNode;
  readonly #samples: Float32Array<ArrayBuffer>;
  #measured = { time: -1, peak: 0 };
  #set: { gain: number; route: Route } = { gain: 1, route: STEREO };
  #sounding: { note: number; envelope: GainNode; oscillators: OscillatorNode[] } | null = null;

  constructor(context: AudioContext) {
    this.#context = context;
    this.#level = context.createGain();
    this.#space = context.createConvolver();
    this.#space.buffer = room(context, 3.5);
    this.#space.connect(this.#level);
    this.#meter = new AnalyserNode(context, { fftSize: 1024 });
    this.#samples = new Float32Array(this.#meter.fftSize);
    this.#level.connect(this.#meter);

    const mono = () =>
      new GainNode(context, { gain: 0, channelCount: 1, channelCountMode: "explicit" });
    this.#ways = { stereo: context.createGain(), left: mono(), right: mono() };
    const sides = context.createChannelMerger(2);
    this.#ways.left.connect(sides, 0, 0);
    this.#ways.right.connect(sides, 0, 1);
    for (const way of Object.values(this.#ways)) this.#level.connect(way);
    this.#ways.stereo.connect(context.destination);
    sides.connect(context.destination);
  }

  /** La nota que está sonando, en semitonos desde Do. */
  get note(): number | null {
    return this.#sounding?.note ?? null;
  }

  /** Lo más fuerte que sonó en este instante, para el medidor. */
  level(): number {
    // La pantalla lo pregunta varias veces por cuadro.
    const time = this.#context.currentTime;
    if (time !== this.#measured.time) {
      this.#meter.getFloatTimeDomainData(this.#samples);
      const peak = this.#samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
      this.#measured = { time, peak };
    }
    return this.#measured.peak;
  }

  /** Sigue lo que sonaba en otro, porque hubo que cambiar de salida de audio. */
  follow(other: Pad) {
    const { held, auto, loud, key } = other;
    this.setLevel(other.#set.gain, other.#set.route);
    if (other.note !== null) this.play(other.note);
    Object.assign(this, { held, auto, loud, key });
  }

  setLevel(gain: number, route: Route = STEREO) {
    this.#set = { gain, route };
    const now = this.#context.currentTime;
    this.#level.gain.setTargetAtTime(gain, now, 0.03);
    const chosen = route.left !== route.right ? "stereo" : route.left === 0 ? "left" : "right";
    for (const [name, way] of Object.entries(this.#ways)) {
      way.gain.setTargetAtTime(name === chosen ? 1 : 0, now, 0.03);
    }
  }

  /** Suena `note`, en semitonos desde Do. Si había otra, una se va mientras entra la nueva. */
  play(note: number, attack = 1.2) {
    this.stop(attack);
    const context = this.#context;
    const now = context.currentTime;
    const envelope = new GainNode(context, { gain: 0 });
    envelope.gain.setTargetAtTime(0.16, now, attack / 3);
    const tone = new BiquadFilterNode(context, { type: "lowpass", frequency: 620, Q: 0.4 });
    tone.connect(envelope).connect(this.#space);

    // El brillo sube y baja muy despacio, para que no suene quieto.
    const drift = new OscillatorNode(context, { frequency: 0.07 });
    const depth = new GainNode(context, { gain: 190 });
    drift.connect(depth).connect(tone.frequency);
    const oscillators = [drift];

    const root = 48 + note;
    for (const [semitones, level] of VOICES) {
      for (const side of [-1, 1]) {
        const frequency = 440 * 2 ** ((root + semitones - 69) / 12);
        const string = new OscillatorNode(context, {
          type: "sawtooth",
          frequency,
          detune: side * 6,
        });
        const volume = new GainNode(context, { gain: level });
        const pan = new StereoPannerNode(context, { pan: side * 0.6 });
        string.connect(volume).connect(pan).connect(tone);
        oscillators.push(string);
      }
    }
    for (const oscillator of oscillators) oscillator.start();
    this.#sounding = { note, envelope, oscillators };
  }

  /** Se va apagando en `release` segundos, después de esperar `delay`. */
  stop(release = 2, delay = 0) {
    this.auto = false;
    if (!this.#sounding) return;
    const { envelope, oscillators } = this.#sounding;
    this.#sounding = null;
    const from = this.#context.currentTime + delay;
    envelope.gain.setTargetAtTime(0, from, release / 3);
    for (const oscillator of oscillators) oscillator.stop(from + release * 2);
  }
}

/**
 * El eco de una sala grande: ruido que se apaga en `seconds`. Es siempre el mismo, porque cada ruido
 * hace sobresalir otras notas. De 1200 probados, este es el más parejo en los doce tonos y los dos lados.
 */
function room(context: AudioContext, seconds: number): AudioBuffer {
  let seed = 466;
  const noise = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return (seed / 2_147_483_647) * 2 - 1;
  };
  const frames = Math.round(context.sampleRate * seconds);
  const buffer = context.createBuffer(2, frames, context.sampleRate);
  for (const channel of [0, 1]) {
    const samples = buffer.getChannelData(channel);
    for (let n = 0; n < frames; n++) {
      samples[n] = noise() * (1 - n / frames) ** 3;
    }
  }
  return buffer;
}

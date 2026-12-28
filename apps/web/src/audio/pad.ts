import { STEREO } from "./deck";
import { type Bank, bringBank, nearest, ROOT } from "./pad-bank";
import { IMITATIONS, type Imitation, type PadSound, type Recipe, WARM } from "./pad-sounds";
import type { Route } from "./protocol";

/** Lo que tarda en pasar de un sonido a otro, en segundos. */
const CHANGE = 1.5;
/** Cada cuántos segundos respira la primera nota. Las otras, cada una más despacio: nunca coinciden. */
const BREATH = 7.3;

/** Una nota sonando. */
interface Sounding {
  note: number;
  /** Con cuál se quería que sonara. */
  wanted: PadSound;
  envelope: GainNode;
  sources: AudioScheduledSourceNode[];
}

/**
 * Colchón de sonido en el tono de la canción.
 *
 * Tapa los silencios: entre canciones, durante una oración o cuando la banda se pierde. No depende
 * de ningún archivo, así que siempre está listo: el que imita un instrumento tarda un rato en armarse, y
 * mientras tanto suena el de siempre.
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
  readonly #context: BaseAudioContext;
  readonly #level: GainNode;
  /** Un camino por cada forma de salir que se haya usado: así, al cambiar, una baja mientras sube la otra. */
  readonly #ways = new Map<string, GainNode>();
  readonly #outputs: ChannelMergerNode;
  readonly #space: ConvolverNode;
  readonly #meter: AnalyserNode;
  readonly #samples: Float32Array<ArrayBuffer>;
  #measured = { time: -1, peak: 0 };
  #set: { gain: number; route: Route } = { gain: 1, route: STEREO };
  #sounding: Sounding | null = null;
  #sound: PadSound = "warm";
  /** Las notas del que se eligió, si ya están. */
  #bank: { sound: PadSound; notes: Bank } | null = null;
  readonly #bring: typeof bringBank;

  constructor(context: BaseAudioContext, bring = bringBank) {
    this.#context = context;
    this.#bring = bring;
    this.#level = context.createGain();
    this.#space = context.createConvolver();
    this.#space.buffer = room(context, 3.5);
    this.#space.connect(this.#level);
    this.#meter = new AnalyserNode(context, { fftSize: 1024 });
    this.#samples = new Float32Array(this.#meter.fftSize);
    this.#level.connect(this.#meter);

    this.#outputs = context.createChannelMerger(context.destination.channelCount);
    this.#outputs.connect(context.destination);
    this.#way(STEREO).gain.value = 1;
  }

  /** Por dónde sale. Con un solo canal, los dos lados van juntos. */
  #way({ left, right }: Route): GainNode {
    const name = `${left} ${right}`;
    const known = this.#ways.get(name);
    if (known) return known;
    const context = this.#context;
    const way = new GainNode(context, { gain: 0 });
    if (left === right) {
      way.channelCount = 1;
      way.channelCountMode = "explicit";
      way.connect(this.#outputs, 0, left);
    } else {
      const sides = context.createChannelSplitter(2);
      way.connect(sides);
      sides.connect(this.#outputs, 0, left);
      sides.connect(this.#outputs, 1, right);
    }
    this.#level.connect(way);
    this.#ways.set(name, way);
    return way;
  }

  /** Con qué va a sonar desde la próxima vez. Lo que ya suena sigue como está. */
  get sound(): PadSound {
    return this.#sound;
  }

  set sound(sound: PadSound) {
    this.#sound = sound;
    if (sound === "warm" || this.#bank?.sound === sound) return;
    this.#bring(sound).then(
      (notes) => {
        if (this.#sound !== sound) return;
        this.#bank = { sound, notes };
        // Ya estaba sonando, con el de siempre en su lugar.
        if (this.#sounding?.wanted === sound) this.#change();
      },
      // Si no se pudo, sigue el de siempre.
      () => {},
    );
  }

  /** Si lo que suena no es lo elegido, pasa de uno a otro sin que quede un hueco. */
  renew() {
    if (this.#sounding && this.#sounding.wanted !== this.#sound) this.#change();
  }

  #change() {
    const { auto, note } = this;
    if (note === null) return;
    this.play(note, CHANGE);
    this.auto = auto;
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
    this.#bank = other.#bank;
    this.sound = other.sound;
    if (other.note !== null) this.play(other.note);
    Object.assign(this, { held, auto, loud, key });
  }

  setLevel(gain: number, route: Route = STEREO) {
    this.#set = { gain, route };
    const now = this.#context.currentTime;
    this.#level.gain.setTargetAtTime(gain, now, 0.03);
    // Si desenchufaron la consola justo antes de empezar, sale por los dos que quedan.
    const { channelCount } = this.#context.destination;
    const fits = Math.max(route.left, route.right) < channelCount;
    const chosen = this.#way(fits ? route : { left: route.left % 2, right: route.right % 2 });
    for (const way of this.#ways.values()) {
      way.gain.setTargetAtTime(way === chosen ? 1 : 0, now, 0.03);
    }
  }

  /** Suena `note`, en semitonos desde Do. Si había otra, una se va mientras entra la nueva. */
  play(note: number, attack = 1.2) {
    this.stop(attack);
    const context = this.#context;
    const now = context.currentTime;
    const wanted = this.#sound;
    const bank = this.#bank?.sound === wanted ? this.#bank.notes : null;
    const imitation = wanted === "warm" ? null : IMITATIONS[wanted];
    const recipe = bank && imitation ? imitation : WARM;
    const envelope = new GainNode(context, { gain: 0 });
    envelope.gain.setTargetAtTime(0.16 * recipe.gain, now, attack / 3);
    const tone = new BiquadFilterNode(context, {
      ...{ type: "lowpass", frequency: recipe.tone, Q: 0.4 },
    });
    tone.connect(envelope).connect(this.#space);
    if (recipe.near)
      envelope.connect(new GainNode(context, { gain: recipe.near })).connect(this.#level);

    // El brillo sube y baja muy despacio, para que no suene quieto.
    const drift = new OscillatorNode(context, { frequency: 0.07 });
    const depth = new GainNode(context, { gain: recipe.drift });
    drift.connect(depth).connect(tone.frequency);
    const sources = [
      drift,
      ...(bank && imitation
        ? this.#imitate(imitation, bank, note, tone)
        : this.#saw(WARM, note, tone)),
    ];
    for (const source of sources) source.start(now);
    this.#sounding = { note, wanted, envelope, sources };
  }

  /** Dos ondas por nota, apenas desafinadas entre sí, una de cada lado. */
  #saw({ voices }: Recipe, note: number, out: AudioNode): AudioScheduledSourceNode[] {
    const context = this.#context;
    const oscillators: OscillatorNode[] = [];
    const root = ROOT + note;
    for (const [semitones, level] of voices) {
      for (const side of [-1, 1]) {
        const frequency = 440 * 2 ** ((root + semitones - 69) / 12);
        const string = new OscillatorNode(context, {
          type: "sawtooth",
          frequency,
          detune: side * 6,
        });
        const volume = new GainNode(context, { gain: level });
        const pan = new StereoPannerNode(context, { pan: side * 0.6 });
        string.connect(volume).connect(pan).connect(out);
        oscillators.push(string);
      }
    }
    return oscillators;
  }

  /** Cada nota ya armada, dando vueltas, y cada una respirando a su tiempo. */
  #imitate(
    { voices, breath }: Imitation,
    bank: Bank,
    note: number,
    out: AudioNode,
  ): AudioScheduledSourceNode[] {
    const context = this.#context;
    const shape = breath.shape === "touch" ? touched(context) : null;
    return voices.flatMap(([semitones, level], index) => {
      const { zone, pace } = nearest(ROOT + note + semitones);
      const buffer = bank.get(zone) ?? null;
      const string = new AudioBufferSourceNode(context, {
        ...{ buffer, loop: true, playbackRate: pace },
        // Afinadas igual, dos que están a una octava podrían taparse una a la otra todo el tiempo.
        detune: index % 2 === 0 ? -3 : 4,
      });
      const frequency = 1 / (BREATH * (1 + index * 0.17));
      const breathing = new OscillatorNode(context, { frequency });
      if (shape) breathing.setPeriodicWave(shape);
      const depth = new GainNode(context, { gain: level * breath.depth });
      const volume = new GainNode(context, { gain: level });
      breathing.connect(depth).connect(volume.gain);
      string.connect(volume).connect(out);
      return [string, breathing];
    });
  }

  /** Se va apagando en `release` segundos, después de esperar `delay`. */
  stop(release = 2, delay = 0) {
    this.auto = false;
    if (!this.#sounding) return;
    const { envelope, sources } = this.#sounding;
    this.#sounding = null;
    const from = this.#context.currentTime + delay;
    envelope.gain.setTargetAtTime(0, from, release / 3);
    for (const source of sources) source.stop(from + release * 2);
  }
}

/** Una vuelta es una tecla apoyada muy suave, que se va apagando. Sube y baja alrededor de cero. */
function touched(context: BaseAudioContext): PeriodicWave {
  const [points, partials] = [1024, 48];
  const level = Array.from({ length: points }, (_, n) => {
    const at = n / points;
    return (1 - Math.exp(-at / 0.012)) * Math.exp(-at / 0.3);
  });
  const middle = level.reduce((sum, x) => sum + x, 0) / points;
  const most = Math.max(...level) - middle;
  const [real, imag] = [new Float32Array(partials), new Float32Array(partials)];
  for (let k = 1; k < partials; k++) {
    level.forEach((x, n) => {
      const angle = (2 * Math.PI * k * n) / points;
      real[k] = (real[k] as number) + (2 / points / most) * x * Math.cos(angle);
      imag[k] = (imag[k] as number) + (2 / points / most) * x * Math.sin(angle);
    });
  }
  return context.createPeriodicWave(real, imag, { disableNormalization: true });
}

/**
 * El eco de una sala grande: ruido que se apaga en `seconds`. Es siempre el mismo, porque cada ruido
 * hace sobresalir otras notas. De 1200 probados, este es el más parejo en los doce tonos y los dos lados.
 */
function room(context: BaseAudioContext, seconds: number): AudioBuffer {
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

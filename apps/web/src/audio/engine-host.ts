import {
  CAPACITY,
  CONSUMED,
  type Command,
  CRASHES,
  clock,
  DECK_WORDS,
  encodeGains,
  encodeMarks,
  FILLED,
  HAVE_GENERATION,
  LOWEST_MARGIN,
  meters,
  PACES,
  ROLES,
  readStatus,
  SEQUENCE,
  type SharedBuffers,
  SOUNDS,
  type Speech,
  STATUS,
  STATUS_WORDS,
  type Timed,
  type Timeline,
  WAKE,
  WANT_GENERATION,
  WANT_ORIGIN,
  WHEN,
  words,
} from "./protocol";

export interface EngineSetup {
  /** El módulo sin compilar: Safari no deja mandarle uno compilado al hilo de audio. */
  wasm: ArrayBuffer;
  buffers: SharedBuffers;
  timeline: Timeline;
  /** Sin esto, nadie anuncia las partes. */
  speech?: Speech | undefined;
}

interface EngineExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  marks(count: number): number;
  shades(count: number): number;
  load(
    sampleRate: number,
    outputs: number,
    maxFrames: number,
    stems: number,
    length: number,
    beats: number,
  ): void;
  word(length: number, ends: number): number;
  set_speech(numbers: number, lead: number): void;
  process(frames: number): number;
  status(): number;
  levels(): number;
  play(): void;
  enter(target: number, countIn: number, keep: number): void;
  stop(fade: number, rewind: number): void;
  keep_going(): void;
  jump(target: number, when: number): void;
  cancel_jump(): void;
  set_loop(section: number): void;
  lower_band(lowered: number, fade: number): void;
  return_band(): void;
  follow_shades(on: number): void;
  set_counting(on: number): void;
  set_swell(on: number): void;
  set_role(stem: number, role: number): void;
  set_master(band: number, guides: number): void;
  set_stem(stem: number, gain: number, left: number, right: number): void;
  set_click(gain: number, left: number, right: number): void;
  set_voice(gain: number, left: number, right: number): void;
  set_marking(sound: number, accent: number, every: number, split: number): void;
  own_click(first: number, length: number): number;
  set_timecode(channel: number, pace: number, gain: number, hour: number): void;
  try_click(): void;
}

/** Lo que queda como se lo dejó. Hay que reponerlo si se levanta otro motor. */
const SETTINGS: ReadonlySet<Command["type"]> = new Set([
  ...(["click", "marking", "master", "voice", "scenes", "counting", "swell", "timecode"] as const),
  "strokes",
]);

const SILENT = new Float32Array(0);

/** Hoy todos los navegadores piden de a 128 cuadros, pero la norma permite que cambie. */
const MAX_FRAMES = 2048;
/** Los medidores se refrescan cada tantos bloques: la vista no nota más que eso. */
const METER_EVERY = 8;
/** Caídas seguidas, sin un solo bloque sano en el medio, a partir de las que no se insiste. */
const MAX_CRASHES = 5;
/** Separa los pedidos de un motor de los del que lo reemplaza después de una caída. */
const GENERATIONS_PER_LIFE = 1 << 20;

/** Compilarlo frena el hilo de audio, y puede haber otra canción sonando: se hace una sola vez. */
let compiled: WebAssembly.Module | null = null;

/**
 * El motor corriendo en el hilo de audio.
 *
 * Nada de lo que pase acá adentro puede dejar a la banda sin pistas: si el motor falla, se levanta
 * otro en el mismo punto de la canción.
 */
export class EngineHost {
  readonly #module: WebAssembly.Module;
  readonly #setup: EngineSetup;
  readonly #control: Int32Array;
  readonly #clock: Float64Array;
  readonly #meters: Float32Array;
  readonly #audio: Float32Array;
  /** Lo último que se pidió de cada perilla, para reponerlo si hay que levantar otro motor. */
  readonly #mixer = new Map<string, Command>();
  /** Lo que hay que hacer en un instante exacto, de lo primero a lo último. */
  #timed: Timed[] = [];
  /** Se pidió que la banda vuelva con la parte que sigue. */
  #returning = false;
  #engine!: EngineExports;
  #floats!: Float32Array;
  #ints!: Int32Array;
  #life = -1;
  #crashes = 0;
  #blocks = 0;

  constructor(setup: EngineSetup) {
    this.#setup = setup;
    compiled ??= new WebAssembly.Module(setup.wasm);
    this.#module = compiled;
    this.#control = words(setup.buffers);
    this.#clock = clock(setup.buffers);
    this.#meters = meters(setup.buffers);
    this.#audio = new Float32Array(setup.buffers.audio);
    this.#start();
  }

  /** Se cayó tantas veces seguidas que no va a volver. */
  get dead(): boolean {
    return this.#crashes >= MAX_CRASHES;
  }

  /** Con `at`, recién cuando el reloj de audio llegue ahí, en el cuadro exacto. */
  run(command: Command, at?: number) {
    if (command.type === "forget") this.#timed = [];
    else if (at === undefined) this.#obey(command);
    else this.#timed = [...this.#timed, { at, command }].sort((one, two) => one.at - two.at);
  }

  #obey(command: Command) {
    if ("stem" in command) this.#mixer.set(`${command.type} ${command.stem}`, command);
    if (SETTINGS.has(command.type)) this.#mixer.set(command.type, command);
    if (command.type === "band") this.#returning = false;
    if (command.type === "returnBand") this.#returning = true;
    if (this.dead) return;
    try {
      this.#apply(command);
    } catch {
      this.#recover();
    }
  }

  /** Llena un bloque que empieza a sonar en `time`: un arreglo por canal de salida. */
  process(out: Float32Array[], time: number) {
    const frames = out[0]?.length ?? 0;
    const { sampleRate } = this.#setup.timeline;
    let done = 0;
    while (done < frames && !this.dead) {
      const [next] = this.#timed;
      const wait = next ? Math.round((next.at - time) * sampleRate) - done : frames;
      if (next && wait <= 0) {
        this.#timed.shift();
        this.#obey(next.command);
        continue;
      }
      const some = Math.min(wait, frames - done);
      this.#fill(out, done, some, time + (done + some) / sampleRate);
      done += some;
    }
  }

  /** `until` es cuándo termina de sonar ese pedazo. */
  #fill(out: Float32Array[], at: number, frames: number, until: number) {
    try {
      const start = this.#engine.process(frames) >> 2;
      for (let channel = 0; channel < out.length; channel++) {
        const samples = out[channel] as Float32Array;
        const from = start + channel * frames;
        for (let n = 0; n < frames; n++) samples[at + n] = this.#floats[from + n] as number;
      }
      this.#publish(until);
      this.#crashes = 0;
    } catch {
      this.#recover();
    }
  }

  #start() {
    const { buffers, timeline, speech } = this.#setup;
    this.#life++;
    const instance = new WebAssembly.Instance(this.#module, { feed: this.#feed() });
    this.#engine = instance.exports as EngineExports;
    const marks = encodeMarks(timeline, speech?.names);
    const at = this.#engine.marks(marks.length);
    new Int32Array(this.#engine.memory.buffer, at, marks.length).set(marks);
    const gains = encodeGains(timeline);
    if (gains.length > 0) {
      const at = this.#engine.shades(gains.length);
      new Float32Array(this.#engine.memory.buffer, at, gains.length).set(gains);
    }
    this.#engine.load(
      timeline.sampleRate,
      buffers.outputs,
      MAX_FRAMES,
      buffers.stems,
      timeline.length,
      timeline.beats.length,
    );
    for (const [index, word] of speech?.words.entries() ?? []) {
      const at = this.#engine.word(word.length, speech?.ends[index] ?? 0);
      new Float32Array(this.#engine.memory.buffer, at, word.length).set(word);
    }
    if (speech) this.#engine.set_speech(speech.numbers, speech.lead);
    // Después de cargar, el motor ya no pide memoria: estas vistas valen para siempre.
    this.#floats = new Float32Array(this.#engine.memory.buffer);
    this.#ints = new Int32Array(this.#engine.memory.buffer);
  }

  #recover() {
    this.#crashes++;
    Atomics.add(this.#control, CRASHES, 1);
    if (this.dead) return;
    try {
      const before = readStatus(this.#setup.buffers);
      this.#start();
      for (const command of this.#mixer.values()) this.#apply(command);
      if (!before) return;
      if (before.lowered) this.#engine.lower_band(1, 0);
      const { phase, position, looping } = before;
      if (phase === "stopped") this.#engine.jump(position, WHEN.now);
      if (looping !== null) this.#engine.set_loop(looping);
      // Como después de una pausa: sigue en la misma parte, no es que entra en una nueva.
      if (phase !== "stopped") this.#engine.enter(position, 0, 1);
      if (this.#returning) this.#engine.return_band();
    } catch {
      this.#crashes = MAX_CRASHES;
    }
  }

  #apply(command: Command) {
    const engine = this.#engine;
    switch (command.type) {
      case "play":
        return engine.play();
      case "enter":
        return engine.enter(command.target, command.countIn, Number(command.keep));
      case "stop":
        return engine.stop(command.fade, Number(command.rewind));
      case "keepGoing":
        return engine.keep_going();
      case "jump":
        return engine.jump(command.target, WHEN[command.when]);
      case "cancelJump":
        return engine.cancel_jump();
      case "loop":
        return engine.set_loop(command.section ?? -1);
      case "stem": {
        const { stem, gain, route } = command;
        return engine.set_stem(stem, gain, route.left, route.right);
      }
      case "click":
        return engine.set_click(command.gain, command.route.left, command.route.right);
      case "marking": {
        const { sound, accent, every, split } = command.marking;
        return engine.set_marking(SOUNDS.indexOf(sound), Number(accent), every, split);
      }
      case "strokes": {
        const { first, beat } = command.strokes ?? { first: SILENT, beat: SILENT };
        for (const [index, stroke] of [beat, first].entries()) {
          const at = engine.own_click(index, stroke.length);
          if (at !== 0) this.#floats.set(stroke, at >> 2);
        }
        return;
      }
      case "tryClick":
        return engine.try_click();
      case "master":
        return engine.set_master(command.band, command.guides);
      case "voice":
        return engine.set_voice(command.gain, command.route.left, command.route.right);
      case "role":
        return engine.set_role(command.stem, ROLES.indexOf(command.role));
      case "band":
        return engine.lower_band(Number(command.lowered), command.fade);
      case "returnBand":
        return engine.return_band();
      case "counting":
        return engine.set_counting(Number(command.on));
      case "swell":
        return engine.set_swell(Number(command.on));
      case "scenes":
        return engine.follow_shades(Number(command.on));
      case "timecode": {
        const { channel = -1, pace = "30", gain = 0, hour = 0 } = command.code ?? {};
        return engine.set_timecode(channel, PACES.indexOf(pace), gain, hour);
      }
      case "forget":
        return;
    }
  }

  /** Lo que el motor le pide a la memoria compartida. */
  #feed() {
    const { stems } = this.#setup.buffers;
    const control = this.#control;
    const audio = this.#audio;
    const base = this.#life * GENERATIONS_PER_LIFE;
    const ring = CAPACITY * 2;
    return {
      request: (deck: number, generation: number, origin: number) => {
        const at = deck * DECK_WORDS;
        Atomics.store(control, at + CONSUMED, 0);
        Atomics.store(control, at + WANT_ORIGIN, origin);
        Atomics.store(control, at + WANT_GENERATION, base + generation);
        Atomics.add(control, WAKE, 1);
        Atomics.notify(control, WAKE);
      },
      filled: (deck: number, generation: number) => {
        const at = deck * DECK_WORDS;
        const current = Atomics.load(control, at + HAVE_GENERATION) === base + generation;
        return current ? Atomics.load(control, at + FILLED) : 0;
      },
      read: (deck: number, from: number, frames: number, out: number) => {
        const margin = Atomics.load(control, deck * DECK_WORDS + FILLED) - from - frames;
        if (margin < (control[LOWEST_MARGIN] as number)) control[LOWEST_MARGIN] = margin;
        const floats = this.#floats;
        let to = out >> 2;
        for (let stem = 0; stem < stems; stem++) {
          const start = (deck * stems + stem) * ring;
          let at = (from * 2) % ring;
          for (let n = frames * 2; n > 0; n--) {
            floats[to++] = audio[start + at] as number;
            if (++at === ring) at = 0;
          }
        }
      },
      consumed: (deck: number, frames: number) => {
        Atomics.store(control, deck * DECK_WORDS + CONSUMED, frames);
      },
    };
  }

  #publish(time: number) {
    const from = this.#engine.status() >> 2;
    Atomics.add(this.#control, SEQUENCE, 1);
    for (let n = 0; n < STATUS_WORDS; n++) {
      this.#control[STATUS + n] = this.#ints[from + n] as number;
    }
    this.#clock[0] = time;
    Atomics.add(this.#control, SEQUENCE, 1);
    if (this.#blocks++ % METER_EVERY === 0) {
      const levels = this.#engine.levels() >> 2;
      for (let n = 0; n < this.#meters.length; n++) {
        this.#meters[n] = this.#floats[levels + n] as number;
      }
    }
  }
}

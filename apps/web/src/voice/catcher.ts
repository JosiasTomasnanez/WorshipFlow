/** Escucha el micrófono y separa la palabra que se dijo del ruido del lugar. */
import { strength } from "./settle";

/** En qué pedazos se mide la fuerza, en segundos. */
const PIECE = 0.02;
/** Cuánto hay que oír más fuerte que el ruido para creer que alguien habla. Un golpe suelto dura menos. */
const SURE = 0.08;
/** Cuánto silencio termina la palabra. «Pre-coro» tiene uno más corto en el medio. */
const QUIET = 0.4;
/** Lo que se guarda de antes y de después: una «f» o una «s» arrancan más bajo que lo que se detecta. */
const BEFORE = 0.25;
const AFTER = 0.12;
/** Más largo no es una palabra: es alguien hablando, o la banda tocando. */
const LONGEST = 3;
/** Con menos que esto no hay voz que valga, aunque el lugar esté en silencio. */
const FAINTEST = 0.006;
/** Cuánto más que el ruido. */
const ABOVE = 3.5;
/** Si la voz no le gana al ruido por esto, la grabación queda sucia y la palabra se puede acomodar mal. */
const CLEAR = 6;
/** De cuánto para atrás se mira el ruido del lugar. */
const RECENT = 2;

export type Caught =
  /** La palabra, con un poco de silencio de cada lado. `noisy`: hay mucho ruido alrededor. */
  | { said: Float32Array; noisy: boolean }
  /** Se oyó algo que no puede ser una sola palabra. */
  | { problem: "long" };

export class Catcher {
  readonly #size: number;
  /** Lo oído desde hace un rato. */
  #pieces: Float32Array[] = [];
  #levels: number[] = [];
  #rest: Float32Array = new Float32Array();
  /** En cuál de esos pedazos empezó a hablar. */
  #start: number | null = null;

  constructor(rate: number) {
    this.#size = Math.round(rate * PIECE);
  }

  /** Alguien está hablando ahora. */
  get hearing() {
    return this.#start !== null;
  }

  /** Lo que sigue del micrófono. Si con eso terminó una palabra, la devuelve. */
  hear(samples: Float32Array): Caught | null {
    const all = new Float32Array(this.#rest.length + samples.length);
    all.set(this.#rest);
    all.set(samples, this.#rest.length);
    let at = 0;
    let caught: Caught | null = null;
    for (; at + this.#size <= all.length; at += this.#size) {
      caught = this.#next(all.slice(at, at + this.#size)) ?? caught;
    }
    this.#rest = all.slice(at);
    return caught;
  }

  /** El ruido del lugar: lo más bajo que se oyó hace poco, sin contar los momentos en que no se oyó nada. */
  #noise(until: number) {
    const before = this.#levels.slice(0, until).sort((one, other) => one - other);
    return before[Math.floor(before.length * 0.3)] ?? 0;
  }

  #next(piece: Float32Array): Caught | null {
    this.#pieces.push(piece);
    this.#levels.push(Math.sqrt(piece.reduce((sum, one) => sum + one * one, 0) / piece.length));
    const now = this.#levels.length;
    const count = (seconds: number) => Math.round(seconds / PIECE);
    if (this.#start === null) {
      const sure = count(SURE);
      const enough = Math.max(FAINTEST, ABOVE * this.#noise(now - sure));
      // Recién empieza a escuchar: todavía no sabe cuánto ruido hay.
      if (now > 2 * sure && this.#levels.slice(-sure).every((level) => level > enough)) {
        this.#start = now - sure;
      } else if (now > count(RECENT)) {
        this.#pieces.shift();
        this.#levels.shift();
      }
      return null;
    }
    const spoken = this.#levels.slice(this.#start);
    const loudest = Math.max(...spoken);
    const noise = this.#noise(this.#start);
    const enough = Math.max(FAINTEST / 2, 2 * noise, loudest / 20);
    const last = this.#start + spoken.findLastIndex((level) => level > enough);
    if (now - last > count(QUIET)) {
      const from = Math.max(0, this.#start - count(BEFORE));
      const pieces = this.#pieces.slice(from, last + 1 + count(AFTER));
      this.#forget();
      const said = new Float32Array(pieces.length * this.#size);
      for (const [index, one] of pieces.entries()) said.set(one, index * this.#size);
      return { said, noisy: loudest < CLEAR * noise };
    }
    if (now - this.#start > count(LONGEST)) {
      this.#forget();
      return { problem: "long" };
    }
    return null;
  }

  /** Lo que se dijo ya no cuenta como ruido del lugar. */
  #forget() {
    const kept = Math.round(QUIET / PIECE / 2);
    this.#pieces = this.#pieces.slice(-kept);
    this.#levels = this.#levels.slice(-kept);
    this.#start = null;
  }
}

/** Cuánto suena un pedacito, de 0 a 1, como lo muestra un medidor. */
export function loudness(samples: Float32Array, rate: number): number {
  const loudest = Math.max(0, ...strength(samples, rate));
  return Math.min(1, Math.max(0, 1 + (20 * Math.log10(loudest || 1e-9)) / 55));
}

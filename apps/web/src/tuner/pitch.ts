/** Qué nota se está tocando, para afinar. */

/** Se escucha a unos 24 mil por segundo: para una cuerda sobra, y es la mitad de trabajo. */
const RATE = 24_000;
/** Lo más grave y lo más agudo que se busca, en golpes por segundo: de un bajo de cinco cuerdas a un violín. */
const [LOWEST, HIGHEST] = [28, 1400];
/** Cuánto se compara, en segundos. Más corto, una cuerda grave no llega a repetirse. */
const WINDOW = 0.085;
/** Cada cuánto se mide, en segundos. */
const STEP = 0.07;
/** Más bajo es el ruido del lugar. */
const FAINTEST = 0.0015;
/** Qué tan parecida tiene que ser una vuelta a la siguiente, de 0 (igual) a 1. Un ruido no se repite. */
const ALIKE = 0.16;

/**
 * La nota de un pedazo de sonido, en golpes por segundo. Se lo compara con él mismo corrido de a poco: donde vuelve
 * a coincidir, dio una vuelta entera. Es el método YIN, de Cheveigné y Kawahara.
 */
export function pitchOf(samples: Float32Array, rate: number): number | null {
  const longest = Math.floor(rate / LOWEST);
  const shortest = Math.floor(rate / HIGHEST);
  const size = samples.length - longest - 1;
  if (size <= 0) return null;
  const power = samples.reduce((sum, one) => sum + one * one, 0) / samples.length;
  if (Math.sqrt(power) < FAINTEST) return null;
  const apart = new Float32Array(longest + 2);
  let total = 0;
  for (let lag = 1; lag < apart.length; lag++) {
    let sum = 0;
    for (let at = 0; at < size; at++) {
      const difference = (samples[at] as number) - (samples[at + lag] as number);
      sum += difference * difference;
    }
    total += sum;
    // Contra lo que venía difiriendo en promedio: así el principio, donde todo se parece, no cuenta.
    apart[lag] = total > 0 ? (sum * lag) / total : 1;
  }
  const like = (lag: number) => apart[lag] as number;
  for (let lag = Math.max(2, shortest); lag <= longest; lag++) {
    if (like(lag) > ALIKE) continue;
    while (lag < longest && like(lag + 1) < like(lag)) lag++;
    // El lugar justo cae entre dos muestras.
    const [before, here, after] = [like(lag - 1), like(lag), like(lag + 1)];
    const bend = before + after - 2 * here;
    return rate / (lag + (bend > 0 ? (before - after) / (2 * bend) : 0));
  }
  return null;
}

/** El La de siempre, y su número entre las teclas del piano como las cuenta el MIDI. */
const [A, A_KEY] = [440, 69];
/** A qué altura está: los enteros son las teclas, y lo que sobra es cuánto está desafinada. */
export const heightOf = (hertz: number) => A_KEY + 12 * Math.log2(hertz / A);

/** Junta lo que va llegando del micrófono y dice a qué altura está, sin saltos sueltos. */
export class Listener {
  readonly #every: number;
  readonly #rate: number;
  #kept: number[] = [];
  #sum = 0;
  #count = 0;
  #wait = 0;
  #last: (number | null)[] = [];

  constructor(rate: number) {
    this.#every = Math.max(1, Math.round(rate / RATE));
    this.#rate = rate / this.#every;
  }

  /** Lo que sigue. `undefined` si todavía no hay nada nuevo que decir, y `null` si no se oye ninguna nota. */
  hear(samples: Float32Array): number | null | undefined {
    const size = Math.ceil(this.#rate * (WINDOW + 1 / LOWEST));
    let news: number | null | undefined;
    for (const sample of samples) {
      this.#sum += sample;
      if (++this.#count < this.#every) continue;
      this.#kept.push(this.#sum / this.#every);
      [this.#sum, this.#count] = [0, 0];
      this.#wait++;
      if (this.#kept.length < size || this.#wait < STEP * this.#rate) continue;
      this.#kept = this.#kept.slice(-size);
      this.#wait = 0;
      const hertz = pitchOf(Float32Array.from(this.#kept), this.#rate);
      this.#last = [...this.#last.slice(-4), hertz && heightOf(hertz)];
      news = this.#agreed();
    }
    return news;
  }

  /** La del medio de las últimas: una medida suelta que se fue de octava no mueve la aguja. */
  #agreed(): number | null {
    const heard = this.#last.filter((one) => one !== null).sort((one, other) => one - other);
    return heard.length < 3 ? null : (heard[heard.length >> 1] as number);
  }
}

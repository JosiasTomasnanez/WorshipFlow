/**
 * Deja una palabra recién dicha lista para que la voz guía la diga justo en el golpe. Pasan por acá las de la
 * app, al compilar (`scripts/build-voice.mjs`), y las que graba cada equipo.
 */

/** Cuánto antes del golpe empieza cada palabra, en segundos. Lo que se oye en el golpe es la primera vocal. */
export const LEAD = 0.1;
/** Con cuánta fuerza habla: como una guía grabada, sin tapar el click. */
const LOUDNESS = 0.14;
const LOUDEST = 0.9;
/** Cada cuánto se mide la fuerza, y en qué pedazo: con menos, se vería cada vibración de la garganta. */
export const STEP = 0.005;
const WINDOW = 0.02;

/** Deja pasar de `low` a `high` hertz. */
function band(samples: Float32Array, rate: number, low: number, high: number): Float32Array {
  const rise = Math.exp((-2 * Math.PI * low) / rate);
  const fall = Math.exp((-2 * Math.PI * high) / rate);
  let [slow, smooth] = [0, 0];
  return samples.map((sample) => {
    slow = sample + rise * (slow - sample);
    smooth += (1 - fall) * (sample - slow - smooth);
    return smooth;
  });
}

/** Con cuánta fuerza suena alrededor de cada momento. */
export function strength(samples: Float32Array, rate: number, window = WINDOW): Float32Array {
  const [step, half] = [Math.round(rate * STEP), Math.round((rate * window) / 2)];
  return Float32Array.from({ length: Math.ceil(samples.length / step) }, (_, at) => {
    const piece = samples.subarray(Math.max(0, at * step - half), at * step + half);
    return Math.sqrt(piece.reduce((sum, one) => sum + one * one, 0) / piece.length);
  });
}

/** Dónde empieza la primera vocal, en muestras. Las consonantes suenan más bajo, o más agudo. */
function vowel(samples: Float32Array, rate: number): number {
  const levels = strength(band(band(samples, rate, 300, 2500), rate, 300, 2500), rate);
  const enough = 0.35 * Math.max(...levels);
  const top = levels.findIndex(
    (one, at) => one > enough && levels.subarray(at, at + 7).every((next) => next <= one),
  );
  const half = (levels[top] ?? 0) / 2;
  const start = levels.subarray(0, Math.max(0, top)).findLastIndex((one) => one < half) + 1;
  return start * Math.round(rate * STEP);
}

/** Sin silencios, con la vocal en su lugar y a la misma fuerza que las demás. */
export function settle(said: Float32Array, rate: number): Float32Array {
  const samples = band(said, rate, 70, rate);
  const levels = strength(samples, rate);
  const peak = Math.max(...levels);
  const loud = levels.filter((one) => one > peak / 6);
  const gain = LOUDNESS / Math.sqrt(loud.reduce((sum, one) => sum + one * one, 0) / loud.length);
  const size = Math.round(rate * STEP);
  const end = Math.min(samples.length, (levels.findLastIndex((one) => one > peak / 60) + 5) * size);
  const from = vowel(samples, rate) - Math.round(LEAD * rate);
  const word = new Float32Array(end - from);
  for (let at = Math.max(0, -from); at < word.length; at++) {
    const louder = (samples[from + at] as number) * gain;
    // Lo que se pasa se dobla de a poco, en vez de cortarse.
    word[at] = LOUDEST * Math.tanh(louder / LOUDEST);
  }
  const fade = (length: number, place: (at: number) => number) => {
    for (let at = 0; at < length; at++) word[place(at)] = (word[place(at)] ?? 0) * (at / length);
  };
  fade(Math.round(0.008 * rate), (at) => at);
  fade(Math.round(0.02 * rate), (at) => word.length - 1 - at);
  return word;
}

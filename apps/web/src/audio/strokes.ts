/** Un golpe de click propio: se saca de cualquier grabación corta, y queda como los de la app. */

/** Lo más que dura, en segundos. El mismo número está en el motor. */
export const LONGEST_STROKE = 0.5;

/** Los dos golpes, a la frecuencia con la que suena el motor: el primero del compás, y los demás. */
export interface Strokes {
  first: Float32Array;
  beat: Float32Array;
}

/** Con cuánta energía se oye el click de siempre. Así, cambiar de sonido no obliga a tocar el volumen. */
const LOUDNESS = 0.00119;
/** Un golpe muy corto no llega a oírse igual de fuerte sin pasarse: hasta acá, y lo que sobra se dobla de a poco. */
const MOST = 4;
const LOUDEST = 0.85;
/** Menos que esto es un archivo en silencio. */
const NOTHING = 0.002;
/** De a cuánto se mira qué tan fuerte viene, en segundos. */
const STEP = 0.001;
/** Desde qué fuerza se siente el golpe. Lo de antes es aire, y lo dejaría tarde. */
const FELT = 0.2;
/** Recién después de esto, algo tan fuerte como el golpe es otro golpe. */
const APART = 0.06;

/** Con cuánta energía se oye: la curva A, que imita al oído, hecha con filtros de un solo paso. */
export function energy(samples: Float32Array, rate: number): number {
  const pole = (edge: number) => 1 - Math.exp((-2 * Math.PI * edge) / rate);
  const cuts = [20.6, 20.6, 107.7, 737.9].map((edge) => ({ pole: pole(edge), below: 0 }));
  const tops = [12_194, 12_194].map((edge) => ({ pole: pole(edge), now: 0 }));
  let sum = 0;
  for (const sample of samples) {
    let heard = sample;
    for (const cut of cuts) {
      cut.below += cut.pole * (heard - cut.below);
      heard -= cut.below;
    }
    for (const top of tops) {
      top.now += top.pole * (heard - top.now);
      heard = top.now;
    }
    sum += (heard * 1.259) ** 2;
  }
  // Más muestras por segundo no es más fuerte.
  return sum / rate;
}

/** El primer golpe de una grabación, cortado justo donde pega. `null` si no se oye nada. */
export function strokeIn(samples: Float32Array, rate: number): Float32Array | null {
  const size = Math.round(rate * STEP);
  const levels = Array.from({ length: Math.ceil(samples.length / size) }, (_, at) =>
    samples
      .subarray(at * size, (at + 1) * size)
      .reduce((most, one) => Math.max(most, Math.abs(one)), 0),
  );
  const peak = levels.reduce((most, one) => Math.max(most, one), 0);
  if (peak < NOTHING) return null;
  const hit = levels.findIndex((level) => level > FELT * peak);
  // Un poco antes, para no cortar el arranque.
  const from = Math.max(0, hit - 1);
  let to = Math.min(levels.length, from + Math.floor(LONGEST_STROKE / STEP));
  let [top, lowest] = [0, peak];
  for (let at = hit; at < to; at++) {
    const level = levels[at] as number;
    top = Math.max(top, level);
    if (at < hit + APART / STEP) continue;
    if (level > 0.35 * top && level > 4 * lowest) to = at - 1;
    lowest = Math.min(lowest, level);
  }
  // Lo que ya no se oye no hace falta.
  const last = levels.slice(from, to).findLastIndex((level) => level > 0.003 * top);
  const stroke = samples.slice(from * size, (from + last + 1) * size);
  const fade = Math.min(Math.round(0.02 * rate), stroke.length >> 1);
  const rise = size >> 1;
  for (let at = 0; at < rise; at++) stroke[at] = (stroke[at] as number) * (at / rise);
  for (let at = 0; at < fade; at++) {
    const place = stroke.length - 1 - at;
    stroke[place] = (stroke[place] as number) * (at / fade);
  }
  return evened(stroke, rate);
}

/** A la misma fuerza que los demás. */
function evened(stroke: Float32Array, rate: number): Float32Array {
  const peak = stroke.reduce((most, one) => Math.max(most, Math.abs(one)), 0);
  const gain = Math.min(Math.sqrt(LOUDNESS / energy(stroke, rate)), (MOST * LOUDEST) / peak);
  return stroke.map((sample) => LOUDEST * Math.tanh((sample * gain) / LOUDEST));
}

/** El mismo, más agudo: para que el primero del compás se distinga si trajeron uno solo. */
export function higher(stroke: Float32Array, times = 1.26): Float32Array {
  return Float32Array.from({ length: Math.floor((stroke.length - 1) / times) }, (_, at) => {
    const place = at * times;
    const before = Math.floor(place);
    const part = place - before;
    const [one = 0, two = 0] = [stroke[before], stroke[before + 1]];
    return one + (two - one) * part;
  });
}

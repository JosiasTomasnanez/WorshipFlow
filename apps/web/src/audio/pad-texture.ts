/**
 * El sonido de los pads que imitan instrumentos: notas quietas, que duran lo que haga falta.
 *
 * No son grabaciones. De cada instrumento se sabe cuánto tiene de cada armónico, y con eso se arma un sonido
 * nuevo: cada armónico se ensancha un poco, como cuando son varios los que tocan, y arranca en cualquier
 * punto. El resultado da la vuelta sin que se note, y no depende de ningún archivo que haya que traer.
 */

export const RATE = 24_000;
/** Cuadros de cada nota. Tiene que ser una potencia de dos. */
export const LENGTH = 2 ** 17;
/** Qué notas se arman, y cada cuántos semitonos: las del medio salen de la más cercana. */
export const LOWEST = 36;
export const APART = 6;

/**
 * Cuánto hay de cada armónico, en decibeles, en las notas 36, 42, 48… Se midió en las grabaciones libres con
 * las que toca la banda de la app (`scripts/build-instruments.mjs`).
 */
const MEASURED = {
  piano: [
    [
      -4, 0, -4, -2, -2, -5, -9, -23, -10, 0, -12, -13, -4, -10, -11, -21, -28, -21, -40, -38, -22,
      -25, -23, -10, -18, -33, -30, -19, -22, -17, -45, -44,
    ],
    [
      -1, 0, -2, -5, -8, -6, -11, -23, -9, -5, -15, -15, -9, -12, -14, -24, -22, -26, -39, -43, -28,
      -31, -22, -11, -23, -38, -33, -32, -29, -46,
    ],
    [
      0, -1, -1, -7, -16, -8, -8, -24, -9, -9, -19, -14, -23, -16, -19, -28, -21, -31, -40, -52,
      -43, -49, -50, -25, -34, -39, -36, -34, -38, -47,
    ],
    [
      0, -1, -9, -10, -11, -19, -8, -38, -26, -17, -21, -24, -24, -29, -28, -40, -32, -38, -50, -53,
      -40, -49, -48, -34, -48, -45, -51, -47,
    ],
    [
      -4, 0, -12, -7, -10, -17, -11, -34, -24, -29, -26, -29, -30, -42, -37, -58, -53, -41, -46,
      -48, -45, -47, -55, -48,
    ],
    [0, -1, -12, -10, -14, -17, -17, -29, -28, -38, -32, -34, -38, -58, -59, -57, -48, -46],
    [0, -14, -23, -23, -28, -28, -37, -35],
    [0, -11, -26, -27, -40, -47],
    [0, -10, -29, -30, -43],
  ],
  strings: [
    [
      0, -2, -7, -7, -13, -21, -20, -21, -24, -29, -27, -30, -29, -31, -36, -33, -32, -37, -37, -39,
      -42, -43, -44, -46, -46, -49, -50, -51, -48,
    ],
    [
      0, -3, -9, -10, -16, -22, -21, -23, -27, -31, -29, -32, -31, -33, -38, -35, -34, -38, -38,
      -40, -43, -43, -46, -46, -46,
    ],
    [
      0, 0, -3, -4, -10, -21, -17, -18, -22, -27, -25, -26, -26, -28, -32, -30, -29, -36, -34, -36,
      -39, -42, -41, -45, -45, -48, -48, -50, -46,
    ],
    [
      -1, 0, -5, -6, -9, -21, -18, -18, -22, -25, -26, -28, -27, -30, -34, -33, -32, -38, -37, -39,
      -41, -46, -44, -48,
    ],
    [
      -1, 0, -7, -8, -8, -16, -17, -18, -21, -22, -25, -29, -29, -34, -36, -38, -39, -42, -43, -44,
      -46,
    ],
    [-1, 0, -4, -5, -8, -12, -14, -18, -21, -19, -23, -28, -28, -35, -34, -36, -39, -40],
    [0, -7, -11, -9, -13, -17, -17, -23, -25, -27, -29, -33, -33],
    [0, -5, -6, -6, -11, -10, -16, -19, -24],
    [0, -5, -7, -6, -11, -11],
  ],
  choir: [
    [
      -14, -12, -9, -9, -8, -6, -2, 0, -1, -5, -8, -10, -6, -8, -10, -15, -21, -25, -28, -29, -30,
      -32, -33, -34, -35, -35, -35, -34, -32, -28, -24, -23,
    ],
    [
      -15, -8, -10, -8, -3, 0, -6, -9, -11, -10, -12, -20, -26, -29, -32, -34, -35, -37, -36, -36,
      -33, -28, -27, -26, -24, -18, -21, -21, -21, -23, -27, -30,
    ],
    [
      -19, -11, -7, 0, -8, -13, -13, -13, -24, -30, -34, -36, -38, -37, -33, -27, -25, -21, -20,
      -19, -19, -23, -26, -29, -33, -36, -35, -36, -38, -39, -40, -46,
    ],
    [
      -10, -7, 0, -2, -7, -9, -20, -28, -32, -34, -32, -25, -19, -16, -14, -18, -24, -27, -29, -32,
      -35, -38, -44, -43, -42, -42, -42, -45, -44, -47, -43, -43,
    ],
    [
      -12, 0, -4, -5, -18, -30, -36, -33, -24, -18, -15, -23, -25, -31, -37, -43, -43, -43, -43,
      -42, -46, -45, -46, -45, -47, -48,
    ],
    [-6, 0, -1, -21, -28, -31, -22, -12, -19, -19, -31, -38, -45, -42, -38, -43, -40, -46],
    [-4, 0, -22, -33, -26, -20, -25, -38, -41, -49, -48, -49, -48],
    [0, -10, -25, -23, -29, -35, -42, -39, -45],
    [0, -18, -21, -31, -39, -40],
  ],
} as const;

/** Las barras de un órgano: suena igual en todo el teclado. */
const ORGAN = [0, -3, -5, -34, -48, -26, -52, -30];
/** Solo octavas: cristalino, y no choca con ningún acorde. */
const GLASS = [0, -5, -60, -9, -60, -60, -60, -14];
/** Casi sin nada arriba. */
const ROUND = [0, -7, -15, -22, -28, -34, -40];

export interface Grain {
  /** De qué está hecho cada nota. */
  timbre: keyof typeof MEASURED | "organ" | "glass" | "round";
  /** Cuánto se abre cada armónico, en centésimas de semitono: uno solo tocando, o muchos. */
  spread: number;
  /** Cuánto queda quieto, de 0 a 1. Lo demás ondula. */
  steady: number;
}

const partials = (timbre: Grain["timbre"], zone: number): readonly number[] => {
  if (timbre === "organ") return ORGAN;
  if (timbre === "glass") return GLASS;
  if (timbre === "round") return ROUND;
  const all = MEASURED[timbre];
  return all[Math.min(zone, all.length - 1)] as readonly number[];
};

/** Una nota, con sus dos lados. */
export type Texture = readonly [left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>];

/** Qué tan distintos son los dos lados. Mucho suena ancho; del todo, en un solo parlante se perdería. */
const SIDE = 0.65;

/** La nota número `zone`, desde la más grave. */
export function texture({ timbre, spread, steady }: Grain, zone: number): Texture {
  const real = new Float64Array(LENGTH);
  const imaginary = new Float64Array(LENGTH);
  const random = dice(1 + zone * 7919);
  const pitch = 440 * 2 ** ((LOWEST + zone * APART - 69) / 12);
  const cycle = LENGTH / RATE;
  let energy = 0;

  /** Suma algo que da `bin` vueltas en toda la nota: la izquierda va en la parte real, y la derecha en la otra. */
  const add = (bin: number, level: number) => {
    if (bin < 1 || bin >= LENGTH / 2) return;
    const middle = random() * 2 * Math.PI;
    // A un cuarto de vuelta, para un lado o para el otro: así los dos quedan igual de fuertes.
    const side = middle + (random() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
    const [mr, mi] = [Math.cos(middle) * level, Math.sin(middle) * level];
    const [sr, si] = [Math.cos(side) * level * SIDE, Math.sin(side) * level * SIDE];
    const [lr, li, rr, ri] = [mr + sr, mi + si, mr - sr, mi - si];
    real[bin] = (real[bin] as number) + lr - ri;
    imaginary[bin] = (imaginary[bin] as number) + li + rr;
    real[LENGTH - bin] = (real[LENGTH - bin] as number) + lr + ri;
    imaginary[LENGTH - bin] = (imaginary[LENGTH - bin] as number) - li + rr;
    energy += level * level;
  };

  partials(timbre, zone).forEach((decibels, index) => {
    const center = pitch * (index + 1) * cycle;
    const level = 10 ** (decibels / 20);
    const wide = Math.max(center * (2 ** (spread / 1200) - 1), 0.5);
    add(Math.round(center), level * Math.sqrt(steady));
    const reach = Math.ceil(wide * 3);
    let total = 0;
    for (let n = -reach; n <= reach; n++) total += Math.exp(-((n / wide) ** 2));
    for (let n = -reach; n <= reach; n++) {
      const share = Math.exp(-((n / wide) ** 2)) / total;
      add(Math.round(center) + n, level * Math.sqrt((1 - steady) * share));
    }
  });

  transform(real, imaginary);
  // Todas igual de fuertes, tengan los armónicos que tengan.
  const gain = 0.25 / Math.sqrt(2 * energy * (1 + SIDE * SIDE));
  return [real, imaginary].map((side) => Float32Array.from(side, (x) => x * gain)) as never;
}

/** Siempre los mismos números: un pad suena igual todas las veces. */
function dice(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

/** La transformada de Fourier, de ida, en el lugar. */
function transform(real: Float64Array, imaginary: Float64Array) {
  const size = real.length;
  for (let from = 1, to = 0; from < size; from++) {
    let bit = size >> 1;
    for (; to & bit; bit >>= 1) to ^= bit;
    to ^= bit;
    if (from >= to) continue;
    for (const side of [real, imaginary]) {
      const kept = side[from] as number;
      side[from] = side[to] as number;
      side[to] = kept;
    }
  }
  const [cosines, sines] = [new Float64Array(size / 2), new Float64Array(size / 2)];
  for (let n = 0; n < size / 2; n++) {
    cosines[n] = Math.cos((2 * Math.PI * n) / size);
    sines[n] = Math.sin((2 * Math.PI * n) / size);
  }
  for (let half = 1; half < size; half *= 2) {
    const step = size / 2 / half;
    for (let start = 0; start < size; start += half * 2) {
      for (let n = 0; n < half; n++) {
        const [c, s] = [cosines[n * step] as number, sines[n * step] as number];
        const [a, b] = [start + n, start + n + half];
        const [x, y] = [real[b] as number, imaginary[b] as number];
        const [turnedX, turnedY] = [x * c - y * s, x * s + y * c];
        real[b] = (real[a] as number) - turnedX;
        imaginary[b] = (imaginary[a] as number) - turnedY;
        real[a] = (real[a] as number) + turnedX;
        imaginary[a] = (imaginary[a] as number) + turnedY;
      }
    }
  }
}

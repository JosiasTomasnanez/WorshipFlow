import type { Grain } from "./pad-texture";

/** Con qué puede sonar el pad. */
export const PAD_SOUNDS = ["warm", "piano", "strings", "choir", "organ", "bright", "deep"] as const;
export type PadSound = (typeof PAD_SOUNDS)[number];

/** Notas sobre la fundamental, en semitonos, con su volumen. Sin tercera: sirve en mayor y menor. */
type Voices = readonly (readonly [semitones: number, level: number])[];

export interface Recipe {
  voices: Voices;
  /** Hasta qué frecuencia deja pasar, y cuánto sube y baja despacio para que no suene quieto. */
  tone: number;
  drift: number;
  /**
   * Cuánto se oye sin el eco de la sala. El eco agranda unas notas y achica otras: cuanto más quieto es el
   * sonido más se nota, y esto lo empareja.
   */
  near: number;
  /** Para que todos se oigan igual de fuertes. */
  gain: number;
}

/** Los que imitan un instrumento. */
export interface Imitation extends Recipe {
  grain: Grain;
  /** Cómo respira cada nota: crece y afloja, o la vuelven a tocar muy suave, cada una a su tiempo. */
  breath: { shape: "swell" | "touch"; depth: number };
}

/** El de siempre. No hay que prepararlo: es también el que suena mientras el otro no está listo. */
export const WARM: Recipe = {
  voices: [
    [-12, 0.5],
    [0, 0.8],
    [7, 0.6],
    [12, 0.5],
    [14, 0.22],
    [19, 0.25],
  ],
  ...{ tone: 620, drift: 190, near: 0, gain: 1 },
};

export const IMITATIONS: Record<Exclude<PadSound, "warm">, Imitation> = {
  piano: {
    voices: [
      [-12, 0.55],
      [0, 0.8],
      [7, 0.6],
      [12, 0.6],
      [14, 0.3],
      [19, 0.35],
      [24, 0.25],
    ],
    grain: { timbre: "piano", spread: 5, steady: 0.8 },
    breath: { shape: "touch", depth: 0.65 },
    ...{ tone: 1500, drift: 300, near: 0.6, gain: 0.72 },
  },
  strings: {
    voices: [
      [-12, 0.7],
      [0, 0.8],
      [7, 0.55],
      [12, 0.6],
      [14, 0.2],
      [19, 0.35],
      [24, 0.2],
    ],
    grain: { timbre: "strings", spread: 22, steady: 0.25 },
    breath: { shape: "swell", depth: 0.3 },
    ...{ tone: 1900, drift: 500, near: 0.35, gain: 1.06 },
  },
  choir: {
    voices: [
      [-12, 0.45],
      [0, 0.8],
      [7, 0.65],
      [12, 0.7],
      [14, 0.2],
      [19, 0.4],
    ],
    grain: { timbre: "choir", spread: 28, steady: 0.2 },
    breath: { shape: "swell", depth: 0.35 },
    ...{ tone: 1800, drift: 400, near: 0.25, gain: 1.05 },
  },
  organ: {
    voices: [
      [-12, 0.6],
      [0, 0.8],
      [7, 0.55],
      [12, 0.45],
      [19, 0.2],
    ],
    grain: { timbre: "organ", spread: 7, steady: 0.7 },
    breath: { shape: "swell", depth: 0.12 },
    ...{ tone: 1500, drift: 250, near: 0.7, gain: 0.87 },
  },
  bright: {
    voices: [
      [0, 0.45],
      [7, 0.35],
      [12, 0.6],
      [19, 0.55],
      [24, 0.6],
      [26, 0.2],
      [31, 0.4],
      [36, 0.2],
    ],
    grain: { timbre: "glass", spread: 12, steady: 0.4 },
    breath: { shape: "swell", depth: 0.55 },
    ...{ tone: 4200, drift: 1200, near: 0.3, gain: 1.07 },
  },
  deep: {
    voices: [
      [-12, 1],
      [0, 0.75],
      [7, 0.3],
      [12, 0.3],
    ],
    grain: { timbre: "round", spread: 16, steady: 0.5 },
    breath: { shape: "swell", depth: 0.25 },
    ...{ tone: 420, drift: 120, near: 0.9, gain: 0.68 },
  },
};

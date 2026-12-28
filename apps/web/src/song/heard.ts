/** Lo que se reconoce al escuchar las pistas, como llega desde `wf-listen`. */
import type { Tempo } from "./grid";

export interface HeardPulse {
  segments: readonly Tempo[];
  /** Cuántos golpes se escucharon. */
  beats: number;
  /** Se sabe cuál es el uno. Si no, es una suposición. */
  sure: boolean;
}

/** Frases sueltas de la voz guía. Las que suenan igual tienen el mismo grupo. */
export interface HeardGuide {
  phrases: readonly { start: number; end: number; group: number }[];
}

export interface HeardKey {
  /** Como «D» o «F#m», o `null` si no hay cómo saberlo. */
  key: string | null;
  confidence: number;
  alternative: string | null;
  /** No se distingue de su relativo: re mayor y si menor tienen las mismas notas. */
  relativeDoubt: boolean;
}

export interface Heard {
  click: HeardPulse | null;
  guide: HeardGuide | null;
  /** El tempo de la banda, para cuando no hay click. */
  tempo: HeardPulse | null;
  key: HeardKey | null;
}

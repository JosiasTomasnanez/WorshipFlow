/**
 * Lo que LibreTracks reconoce al escuchar las pistas, como llega desde `wf-intake`. Solo lo que usamos.
 */

/** Un tramo con el mismo pulso, desde un uno. */
export interface HeardTempo {
  startSeconds: number;
  /** Negras por minuto. */
  bpm: number;
  beatsPerBar: number;
  beatUnit: number;
  bars: number;
  endBpm?: number | undefined;
}

export interface ClickAnalysis {
  segments: readonly HeardTempo[];
  beatCount: number;
  /** El click marca distinto el uno. Si no, es una suposición. */
  downbeatKnown: boolean;
}

/** Frases sueltas de la voz guía. Las que suenan igual tienen el mismo grupo. */
export interface GuideAnalysis {
  announcements: readonly { startSeconds: number; endSeconds: number; group: number }[];
}

export interface KeyAnalysis {
  /** Como «D» o «F#m», o `null` si no hay cómo saberlo. */
  key: string | null;
  confidence: number;
  alternative: string | null;
  /** No se distingue de su relativo: re mayor y si menor tienen las mismas notas. */
  relativeDoubt: boolean;
}

export interface Heard {
  click: ClickAnalysis | null;
  guide: GuideAnalysis | null;
  /** El tempo de la banda, para cuando no hay click. */
  tempo: ClickAnalysis | null;
  key: KeyAnalysis | null;
}

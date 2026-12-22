import type { Route, Status, Timeline, When } from "./protocol";

export const STEREO: Route = { left: 0, right: 1 };
export const LEFT: Route = { left: 0, right: 0 };
export const RIGHT: Route = { left: 1, right: 1 };

/** Una canción lista para sonar, sin importar de dónde salen sus pistas. */
export interface Deck {
  readonly context: AudioContext;
  readonly timeline: Timeline;
  readonly stems: number;
  play(countIn?: number): void;
  /** Baja el volumen en `fade` segundos y se detiene donde está, o vuelve al principio. */
  stop(fade?: number, rewind?: boolean): void;
  jump(target: number, when?: When): void;
  cancelJump(): void;
  repeat(section: number | null): void;
  setStem(stem: number, gain: number, route?: Route): void;
  setClick(gain: number, route?: Route): void;
  status(): Status;
  /** Cuadro que se está oyendo ahora, que es un poco anterior al que se está calculando. */
  heardPosition(): number;
}

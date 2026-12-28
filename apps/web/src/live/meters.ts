import type { Channel } from "./mix";

/** De dónde salen los medidores: del motor, o de lo que cuenta el equipo que dirige. */
export interface Meters {
  /** Qué tan fuerte está saliendo un canal por cada lado. */
  level(channel: Pick<Channel, "id" | "stems">, side: 0 | 1): number;
  /** Lo mismo, de todo junto. */
  outputLevel(side: 0 | 1): number;
}

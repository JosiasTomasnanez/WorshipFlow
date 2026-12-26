/** Una canción, o todas las de una reunión, dibujadas en redondo con su propio sonido. */
import type { SectionKind } from "../song/demo";
import type { Played } from "./glance";

/** Una parte: todas sus rayitas en un solo trazo, que es lo que menos cuesta dibujar. */
export interface Arc {
  kind: SectionKind;
  path: string;
}

export interface Ring {
  /** Rayitas en toda la vuelta. */
  lines: number;
  /** Desde dónde salen. El borde del disco está a 100 del centro. */
  inner: number;
}

/** Hasta dónde llega lo más fuerte. */
const OUTER = 97;
/** Hasta lo más suave deja una marca. Es parte de cien, como el sonido. */
const LOWEST = 8;
/** El aire entre partes y entre canciones, en grados. Con muchas se achica: si no, no quedaría vuelta. */
const APART = { part: { most: 3, all: 40 }, song: { most: 7, all: 44 } };

const space = ({ most, all }: { most: number; all: number }, count: number) =>
  Math.min(most, all / count);

const point = (radius: number, angle: number) => {
  // Arranca arriba y va como las agujas del reloj.
  const turned = ((angle - 90) * Math.PI) / 180;
  return `${(radius * Math.cos(turned)).toFixed(1)} ${(radius * Math.sin(turned)).toFixed(1)}`;
};

export function ring(songs: readonly (readonly Played[])[], { lines, inner }: Ring): Arc[] {
  const some = songs.filter((parts) => parts.length > 0);
  const all = some.flat();
  if (all.length === 0) return [];
  const bars = all.reduce((sum, part) => sum + part.bars, 0);
  const gap = space(APART.part, all.length);
  const apart = some.length > 1 ? space(APART.song, some.length) : 0;
  const free = 360 - gap * all.length - apart * some.length;
  let angle = (gap + apart) / 2;
  return some.flatMap((parts) => {
    const arcs = parts.map(({ kind, bars: long, wave }) => {
      const span = (free * long) / bars;
      const count = Math.max(1, Math.round((lines * long) / bars));
      const path = Array.from({ length: count }, (_, line) => {
        const from = Math.floor((line * wave.length) / count);
        const to = Math.max(from + 1, Math.floor(((line + 1) * wave.length) / count));
        const loud = Math.max(LOWEST, ...wave.slice(from, to));
        const at = angle + (span * (line + 0.5)) / count;
        return `M${point(inner, at)}L${point(inner + ((OUTER - inner) * loud) / 100, at)}`;
      }).join("");
      angle += span + gap;
      return { kind, path };
    });
    angle += apart;
    return arcs;
  });
}

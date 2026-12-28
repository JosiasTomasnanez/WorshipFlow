/** De qué color se ve cada parte de una canción. */
import { kindOf } from "./arrangement";
import type { SectionKind } from "./demo";

/** Los que se pueden elegir. Con otro acá, una app de antes no abriría la copia: hay que subirle la versión. */
export const COLORS = {
  blue: "Azul",
  teal: "Turquesa",
  green: "Verde",
  lime: "Lima",
  yellow: "Amarillo",
  orange: "Naranja",
  red: "Rojo",
  pink: "Rosa",
  magenta: "Fucsia",
  violet: "Violeta",
  indigo: "Índigo",
  gray: "Gris",
} as const;

export type Color = keyof typeof COLORS;
/** Lo que va en `data-tone`. */
export type Tone = SectionKind | Color;

/** El que toma sola cada una, por lo que es. Son los mismos que en `styles.css`. */
const USUAL: Record<SectionKind, Color> = {
  ...{ intro: "gray", verse: "blue", prechorus: "teal", chorus: "orange" },
  ...{ bridge: "yellow", interlude: "violet", ending: "gray", endless: "green" },
};

export const usualColor = (name: string): Color => USUAL[kindOf(name)];

interface Painted {
  name: string | null;
  /** El que eligieron. Sin esto, el que le toca por el nombre. */
  color?: Color | undefined;
}

export const toneOf = ({
  name,
  kind = kindOf(name),
  color,
}: Painted & { name: string; kind?: SectionKind }): Tone => color ?? kind;

/** Los que eligieron, por el nombre de la parte. */
export const colorsIn = (parts: readonly Painted[]): ReadonlyMap<string, Color> =>
  new Map(parts.flatMap(({ name, color }) => (name && color ? [[name, color] as const] : [])));

/** Todas las que se llaman así van de ese color: si no, el color no diría en qué parte están. */
export const painted = <T extends Painted>(
  parts: readonly T[],
  name: string,
  color: Color | undefined,
): readonly T[] => {
  const wrong = (part: T) => part.name === name && part.color !== color;
  return parts.some(wrong) ? parts.map((part) => (wrong(part) ? { ...part, color } : part)) : parts;
};

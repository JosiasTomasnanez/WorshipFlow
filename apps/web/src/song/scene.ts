import { TELLINGS, type Telling } from "../audio/protocol";
import type { Endless } from "./endless";

/** Lo que cambia solo en una parte del orden, comparado con cómo está la mezcla. */
export interface Scene {
  /** Cuánto se oye cada pista. Las que no están suenan como en la mezcla. */
  tracks?: Readonly<Record<string, number>>;
  /** Si suena el pad, haga lo que haga en el resto de la canción. */
  pad?: boolean;
  /** Cómo la anuncia la voz guía. Si no está, como a las demás. */
  guide?: Telling;
  /** Desde qué compás de la parte, contando desde 0. Hasta ahí sigue como venía. */
  from?: number;
  /** En cuántos compases llegan las pistas a oírse así. Si no está, cambian de una. */
  over?: number;
}

/** Una parte de lo grabado, con algo cambiado. */
export interface Staged {
  part: number;
  scene?: Scene;
  /** Cuántos golpes antes termina. */
  less?: number;
  /** Lo que tienen que tener en cuenta los que tocan: «Suave», «Entra la batería». No cambia cómo suena. */
  hint?: string;
}

/** Más largo que esto no se lee de reojo. */
export const LONGEST_HINT = 40;

/** Lo que puede ir en el orden: una parte de lo grabado, por su lugar, o una sin final. */
export type Item = number | Staged | Endless;

/** Qué parte de lo grabado es. Nada, si no está grabada. */
export const partOf = (item: Item | undefined): number | null =>
  typeof item === "number" ? item : typeof item === "object" ? item.part : null;

export const sceneOf = (item: Item | undefined): Scene | undefined =>
  typeof item === "object" ? item.scene : undefined;

export const lessOf = (item: Item | undefined): number =>
  (typeof item === "object" && item.less) || 0;

export const hintOf = (item: Item | undefined): string | undefined =>
  typeof item === "object" ? item.hint : undefined;

/** Lo mismo, con otra parte en su lugar. */
export const withPart = (item: Item, part: number): Item =>
  typeof item === "object" ? { ...item, part } : part;

/** Lo que se puede elegir para una pista. */
export const LEVELS = [
  { value: 0, name: "Nada" },
  { value: 0.35, name: "Menos" },
  { value: 1, name: "Igual" },
  { value: 1.4, name: "Más" },
] as const;
/** Más fuerte que esto no lo pide nadie: sería un error. */
export const LOUDEST_SCENE = 2;

/** Si no cambia nada, es una parte común. */
function made(part: number, { scene, less = 0, hint }: Omit<Staged, "part">): Item {
  const changes = scene && Object.keys(scene).length > 0;
  return changes || less > 0 || hint
    ? { part, ...(changes && { scene }), ...(less > 0 && { less }), ...(hint && { hint }) }
    : part;
}

const detailsOf = (item: Item): Omit<Staged, "part"> => (typeof item === "object" ? item : {});

/** La parte termina tantos golpes antes. */
export function withLess(item: Item, less: number): Item {
  const part = partOf(item);
  return part === null ? item : made(part, { ...detailsOf(item), less });
}

/** La parte lleva esta indicación. Vacía, ninguna. */
export function withHint(item: Item, hint: string): Item {
  const part = partOf(item);
  const short = hint.trim().replace(/\s+/g, " ").slice(0, LONGEST_HINT).trim();
  return part === null ? item : made(part, { ...detailsOf(item), hint: short });
}

/** La parte suena así. */
export function withScene(item: Item, { tracks = {}, pad, guide, from, over }: Scene): Item {
  const part = partOf(item);
  if (part === null) return item;
  // Siempre en el mismo orden: así dos que suenan igual son iguales.
  const changed = Object.entries(tracks)
    .filter(([, gain]) => gain !== 1)
    .sort(([one], [other]) => (one < other ? -1 : 1));
  const scene: Scene = {
    ...(changed.length > 0 && { tracks: Object.fromEntries(changed) }),
    ...(pad !== undefined && { pad }),
    ...(guide && { guide }),
    ...(from && { from }),
    ...(over && { over }),
  };
  return made(part, { ...detailsOf(item), scene });
}

/**
 * La misma, si ahora son varias una atrás de la otra. Lo que cambia llega con la primera y en las demás ya llegó, y
 * lo que termina antes es la última. La indicación se dice una vez.
 */
export function inPieces(item: Item, parts: readonly number[]): readonly Item[] {
  const { from: _, over: __, ...arrived } = sceneOf(item) ?? {};
  return parts.map((part, at) => {
    const own = at > 0 ? withHint(withScene(item, arrived), "") : item;
    return withPart(at < parts.length - 1 ? withLess(own, 0) : own, part);
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Más compases o golpes que estos no tiene ninguna canción. */
const MOST = 100_000;
const isCount = (value: unknown) =>
  value === undefined ||
  (Number.isInteger(value) && (value as number) > 0 && (value as number) <= MOST);

/** Lo guardado, o lo que llegó de otro equipo, puede ser cualquier cosa. */
export function isStaged(value: unknown, parts: number): value is Staged {
  // Una a la que no le cambia nada va con su número y listo.
  if (!isRecord(value) || (value.scene ?? value.less ?? value.hint) === undefined) return false;
  const { part, scene = {}, less, hint } = value;
  if (!isRecord(scene)) return false;
  const { tracks = {}, pad, guide, from, over } = scene;
  return (
    [less, from, over].every(isCount) &&
    (hint === undefined ||
      (typeof hint === "string" && hint !== "" && hint.length <= LONGEST_HINT)) &&
    Number.isInteger(part) &&
    (part as number) >= 0 &&
    (part as number) < parts &&
    isRecord(tracks) &&
    Object.values(tracks).every(
      (gain) => typeof gain === "number" && gain >= 0 && gain <= LOUDEST_SCENE,
    ) &&
    (pad === undefined || typeof pad === "boolean") &&
    (guide === undefined || TELLINGS.some((telling) => telling === guide))
  );
}

/** Cuánto se oye cada pista, en el orden en que las tiene la canción. Nada, si ninguna cambia. */
export function gainsOf(
  stems: readonly { id: string }[],
  scene: Scene | undefined,
): readonly number[] | undefined {
  const gains = stems.map(({ id }) => scene?.tracks?.[id] ?? 1);
  return gains.some((gain) => gain !== 1) ? gains : undefined;
}

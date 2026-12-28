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
}

/** Una parte de lo grabado, con algo cambiado. */
export interface Staged {
  part: number;
  scene: Scene;
}

/** Lo que puede ir en el orden: una parte de lo grabado, por su lugar, o una sin final. */
export type Item = number | Staged | Endless;

/** Qué parte de lo grabado es. Nada, si no está grabada. */
export const partOf = (item: Item | undefined): number | null =>
  typeof item === "number" ? item : typeof item === "object" ? item.part : null;

export const sceneOf = (item: Item | undefined): Scene | undefined =>
  typeof item === "object" ? item.scene : undefined;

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

/** Cómo queda la parte. Si al final no cambia nada, es una parte común. */
export function withScene(item: Item, { tracks = {}, pad, guide }: Scene): Item {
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
  };
  return Object.keys(scene).length > 0 ? { part, scene } : part;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Lo guardado, o lo que llegó de otro equipo, puede ser cualquier cosa. */
export function isStaged(value: unknown, parts: number): value is Staged {
  if (!isRecord(value) || !isRecord(value.scene)) return false;
  const { part, scene } = value;
  const { tracks = {}, pad, guide } = scene;
  return (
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

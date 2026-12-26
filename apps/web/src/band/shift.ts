/** Lo que alguien movió en la mezcla. Viaja solo eso: así dos personas pueden mover cosas distintas a la vez. */
import { type Channel, LOUDEST, type Mix, sameRoute } from "../live/mix";
import { isRoute } from "../live/spread";

type Moved = Partial<Pick<Channel, "level" | "route" | "muted" | "solo">>;

export interface Shift {
  master?: number;
  /** Por el nombre interno de cada perilla. */
  channels: Record<string, Moved>;
}

/** Qué cambió entre una mezcla y otra. `null` si están iguales. */
export function shiftOf(before: Mix, after: Mix): Shift | null {
  const moved = [...after.groups, ...after.tracks].flatMap((now): [string, Moved][] => {
    const old = [...before.groups, ...before.tracks].find(({ id }) => id === now.id);
    if (!old || old === now) return [];
    const news: Moved = {
      ...(old.level !== now.level && { level: now.level }),
      ...(old.muted !== now.muted && { muted: now.muted }),
      ...(old.solo !== now.solo && { solo: now.solo }),
      ...(!sameRoute(old.route, now.route) && { route: now.route }),
    };
    return Object.keys(news).length > 0 ? [[now.id, news]] : [];
  });
  const master = before.master !== after.master;
  if (moved.length === 0 && !master) return null;
  return { ...(master && { master: after.master }), channels: Object.fromEntries(moved) };
}

/** Las dos cosas en una, primero la primera. */
export function joined(first: Shift, second: Shift): Shift {
  const channels = { ...first.channels };
  for (const [id, news] of Object.entries(second.channels)) {
    channels[id] = { ...channels[id], ...news };
  }
  return { ...first, ...second, channels };
}

/** La mezcla con eso movido. Lo que no está en esta canción, o en esta consola, no se hace. */
export function shifted(mix: Mix, { master, channels }: Shift): Mix {
  const move = (one: Channel): Channel => {
    const news = Object.hasOwn(channels, one.id) && channels[one.id];
    if (!news) return one;
    const { route = one.route } = news;
    return { ...one, ...news, route: isRoute(route, mix.outputs, mix.taken) ? route : one.route };
  };
  return {
    ...mix,
    master: master ?? mix.master,
    groups: mix.groups.map(move),
    tracks: mix.tracks.map(move),
  };
}

type Found = Record<string, unknown>;
const isRecord = (value: unknown): value is Found => typeof value === "object" && value !== null;
const isLevel = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= LOUDEST;

/** Viene de otro equipo: puede ser cualquier cosa. */
export function readShift(value: unknown): Shift | null {
  if (!isRecord(value) || !isRecord(value.channels)) return null;
  const channels = Object.entries(value.channels).map(([id, news]): [string, Moved] => {
    const { level, muted, solo, route } = isRecord(news) ? news : ({} as Found);
    const { left, right } = isRecord(route) ? route : ({} as Found);
    return [
      id,
      {
        ...(isLevel(level) && { level }),
        ...(typeof muted === "boolean" && { muted }),
        ...(typeof solo === "boolean" && { solo }),
        ...(typeof left === "number" && typeof right === "number" && { route: { left, right } }),
      },
    ];
  });
  const { master } = value;
  return { ...(isLevel(master) && { master }), channels: Object.fromEntries(channels) };
}

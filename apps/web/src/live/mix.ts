import { LEFT, RIGHT, STEREO } from "../audio/deck";
import type { Route } from "../audio/protocol";
import type { Song, Stem } from "../song/demo";
import { recall, remember } from "../ui/memory";

/** Una perilla de la mezcla. */
export interface Channel {
  id: string;
  name: string;
  /** Recorrido de la perilla. En 1 suena como se grabó. */
  level: number;
  route: Route;
  muted: boolean;
  /** Si alguna está sola, las demás se callan. */
  solo: boolean;
  /** Las pistas que mueve, por su lugar en la canción. */
  stems: readonly number[];
}

export interface Mix {
  master: number;
  /** El click, el pad y cada familia de instrumentos. */
  groups: readonly Channel[];
  /** Cada instrumento por separado. */
  tracks: readonly Channel[];
}

/** Hasta dónde sube una perilla: unos 4 decibeles por encima de lo grabado. */
export const LOUDEST = 1.25;
/** El click y el pad los genera la app, bastante fuertes. */
const OWN_LEVEL = 0.85;

const GROUPS: Record<string, string> = {
  guide: "Guía",
  drums: "Batería",
  bass: "Bajo",
  guitar: "Guitarras",
  keys: "Teclas",
  strings: "Cuerdas",
  voices: "Coros",
  other: "Otros",
};

/** Las que orientan a los músicos. No las calla el "solo" de otra ni bajar la banda. */
const GUIDES = new Set(["click", "guide"]);
export const isGuide = (id: string) => GUIDES.has(id);

const kindOf = (stem: Stem) => (stem.kind in GROUPS ? stem.kind : "other");
const channel = (id: string, name: string, stems: number[], level = 1): Channel => ({
  id,
  name,
  level,
  route: STEREO,
  muted: false,
  solo: false,
  stems,
});

export function freshMix(song: Song): Mix {
  // El click del multitrack no aparece: suena el del motor, que sigue marcando aunque se salte.
  const stems = song.stems
    .map((stem, index) => ({ ...stem, index, kind: kindOf(stem) }))
    .filter((_, index) => song.stems[index]?.kind !== "click");
  const families = Object.entries(GROUPS).map(([kind, name]) => ({
    kind,
    name,
    own: stems.filter((stem) => stem.kind === kind),
  }));
  return {
    master: 1,
    groups: [
      channel("click", "Click", [], OWN_LEVEL),
      channel("pad", "Pad", [], OWN_LEVEL),
      ...families
        .filter(({ own }) => own.length > 0)
        .map(({ kind, name, own }) =>
          channel(
            kind,
            name,
            own.map((stem) => stem.index),
          ),
        ),
    ],
    tracks: families.flatMap(({ own }) =>
      own.map((stem) => channel(`stem:${stem.id}`, stem.name, [stem.index])),
    ),
  };
}

/** El oído no es parejo: con el cuadrado, el medio del recorrido suena a la mitad. */
const loudness = (level: number) => level ** 2;

/**
 * Los volúmenes como vienen de fábrica. Los lados quedan: se eligen una vez, según cómo está conectado
 * el equipo, y cambiarlos tocando mandaría el click a la iglesia.
 */
export function resetLevels(mix: Mix, song: Song): Mix {
  const { master, groups, tracks } = freshMix(song);
  const keep = (fresh: readonly Channel[], from: readonly Channel[]) =>
    fresh.map((one) => ({
      ...one,
      route: from.find((other) => other.id === one.id)?.route ?? one.route,
    }));
  return { master, groups: keep(groups, mix.groups), tracks: keep(tracks, mix.tracks) };
}

/** Hay algo que no se va a oír: conviene saberlo antes de tocar. */
export const isHushed = ({ master, groups, tracks }: Mix) =>
  master === 0 || [...groups, ...tracks].some((one) => one.muted || one.solo || one.level === 0);

/** Qué le toca a cada cosa que suena, una vez sumado todo lo que la afecta. */
export interface Levels {
  master: number;
  click: Output;
  pad: Output;
  stems: Output[];
}
export interface Output {
  gain: number;
  route: Route;
}

/** Con `rescue` el pad suena aunque esté callado en la mezcla: es lo único que queda. */
export function levels({ master, groups, tracks }: Mix, stems: number, rescue = false): Levels {
  const alone = [...groups, ...tracks].some((one) => one.solo);
  const own = (id: string): Output => {
    const found = groups.find((group) => group.id === id) as Channel;
    const silent = found.muted || (alone && !found.solo && !isGuide(id));
    return { gain: silent ? 0 : loudness(found.level), route: found.route };
  };
  const pad = own("pad");
  // Va por otro camino que las pistas, así que la perilla general se le aplica acá.
  const mixed = pad.gain * loudness(master);
  const result: Levels = {
    master: loudness(master),
    click: own("click"),
    pad: { ...pad, gain: rescue ? mixed || loudness(OWN_LEVEL) : mixed },
    stems: Array.from({ length: stems }, () => ({ gain: 0, route: STEREO })),
  };
  for (const track of tracks) {
    const [stem] = track.stems as [number];
    const group = groups.find((other) => other.stems.includes(stem)) as Channel;
    const chosen = track.solo || group.solo || isGuide(group.id);
    const silent = track.muted || group.muted || (alone && !chosen);
    result.stems[stem] = {
      gain: silent ? 0 : loudness(track.level) * loudness(group.level),
      route: track.route,
    };
  }
  return result;
}

/** Cuánto se oye de un canal, contando lo que lo calla desde otro lado: su familia, o el solo de otro. */
export type Heard = "all" | "some" | "none";

export function heard({ click, pad, stems }: Levels, channel: Channel): Heard {
  const own: Record<string, Output> = { click, pad };
  const outputs = channel.stems.map((stem) => stems[stem]);
  const quiet = (channel.id in own ? [own[channel.id]] : outputs).filter(
    (one) => !one?.gain,
  ).length;
  if (quiet === 0) return "all";
  return quiet < outputs.length ? "some" : "none";
}

export const sameRoute = (a: Route, b: Route) => a.left === b.left && a.right === b.right;

/** Los lados por los que sale. En una familia, cada lado cuenta si lo usan todas sus pistas. */
export function sides({ route }: Pick<Channel, "route">): { left: boolean; right: boolean } {
  return { left: route.left === 0, right: route.right === 1 };
}

/** Prende o apaga un lado. Nunca quedan los dos apagados: para callar algo está el silencio. */
export function toggleSide(route: Route, side: "left" | "right"): Route {
  const on = sides({ route });
  const both = on.left && on.right;
  if (both) return side === "left" ? RIGHT : LEFT;
  return on[side] ? (side === "left" ? RIGHT : LEFT) : STEREO;
}

/** Cambia una perilla. El lado de una familia es el de todas sus pistas, y al revés. */
export function change(mix: Mix, id: string, changes: Partial<Channel>): Mix {
  const apply = (one: Channel) => (one.id === id ? { ...one, ...changes } : one);
  const groups = mix.groups.map(apply);
  const tracks = mix.tracks.map(apply);
  if (!changes.route) return { ...mix, groups, tracks };

  const family = groups.find((group) => group.id === id);
  if (family) {
    const { route } = family;
    const moved = tracks.map((track) =>
      family.stems.includes(track.stems[0] as number) ? { ...track, route } : track,
    );
    return { ...mix, groups, tracks: moved };
  }
  return { ...mix, groups: groups.map((group) => follow(group, tracks)), tracks };
}

/** Si todas las pistas de una familia salen por el mismo lado, la familia también. */
function follow(group: Channel, tracks: readonly Channel[]): Channel {
  const [first, ...rest] = tracks.filter((track) => group.stems.includes(track.stems[0] as number));
  if (!first) return group;
  const together = rest.every((track) => sameRoute(track.route, first.route));
  return { ...group, route: together ? first.route : STEREO };
}

/** Reparte todo de una vez: `route` dice por dónde sale cada familia. */
export const arrange = (mix: Mix, route: (id: string) => Route): Mix =>
  mix.groups.reduce((moved, { id }) => change(moved, id, { route: route(id) }), mix);

export const isArranged = (mix: Mix, route: (id: string) => Route) => {
  const wanted = arrange(mix, route);
  return [...mix.groups, ...mix.tracks].every((one, index) =>
    sameRoute(one.route, ([...wanted.groups, ...wanted.tracks][index] as Channel).route),
  );
};

/** Lo que más se usa con un solo cable: quien toca oye el click y la iglesia no. */
const APART = (id: string): Route => (isGuide(id) ? LEFT : RIGHT);

export const isClickApart = (mix: Mix) => isArranged(mix, APART);
export const setClickApart = (mix: Mix, on: boolean) => arrange(mix, on ? APART : () => STEREO);

/** Los que están solos: mientras haya uno, lo demás está callado. */
export const alone = ({ groups, tracks }: Mix) => [...groups, ...tracks].filter((one) => one.solo);

export function withoutSolo(mix: Mix): Mix {
  const off = (one: Channel) => ({ ...one, solo: false });
  return { ...mix, groups: mix.groups.map(off), tracks: mix.tracks.map(off) };
}

const KEY = "mezcla";

/** Guarda la mezcla en este equipo. Lo que está solo no: al volver parecería que falta la banda. */
export function saveMix({ master, groups, tracks }: Mix) {
  const channels = [...groups, ...tracks].map(({ id, level, route, muted }) => [
    id,
    { level, muted, route: [route.left, route.right] },
  ]);
  remember(KEY, { master, channels: Object.fromEntries(channels) });
}

/** La mezcla de la última vez, o la de fábrica para lo que no esté. */
export function savedMix(song: Song): Mix {
  const mix = freshMix(song);
  const saved = recall(KEY);
  if (!isRecord(saved) || !isRecord(saved.channels)) return mix;
  const { channels } = saved;
  const restore = (one: Channel): Channel => {
    const found = channels[one.id];
    if (!isRecord(found)) return one;
    const [left, right] = Array.isArray(found.route) ? found.route : [];
    const route = [STEREO, LEFT, RIGHT].find((known) => sameRoute(known, { left, right }));
    return {
      ...one,
      level: isLevel(found.level) ? found.level : one.level,
      muted: found.muted === true,
      route: route ?? one.route,
    };
  };
  return {
    master: isLevel(saved.master) ? saved.master : mix.master,
    groups: mix.groups.map(restore),
    tracks: mix.tracks.map(restore),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const isLevel = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= LOUDEST;

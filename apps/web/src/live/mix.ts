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
  /** La grabación original, para sacarse una duda. No se suma a la banda: solo se la oye sola. */
  original?: boolean;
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

/** Las familias de instrumentos, en el orden de la mezcla. Son las que reconoce `wf-intake`. */
export const GROUPS: Record<string, string> = {
  guide: "Guía",
  drums: "Batería",
  bass: "Bajo",
  guitar: "Guitarras",
  keys: "Teclas",
  synth: "Sintes",
  strings: "Cuerdas",
  winds: "Vientos",
  voices: "Coros",
  other: "Otros",
  /** La canción entera en un solo archivo. */
  reference: "Original",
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
  // Si es lo único que trajeron, la original es lo que se toca.
  const band = stems.some(({ kind }) => kind !== "reference" && !isGuide(kind));
  const original = (kind: string) => (band && kind === "reference" ? { original: true } : {});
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
        .map(({ kind, name, own }) => ({
          ...channel(
            kind,
            name,
            own.map((stem) => stem.index),
          ),
          ...original(kind),
        })),
    ],
    tracks: families.flatMap(({ kind, own }) =>
      own.map((stem) => ({
        ...channel(`stem:${stem.id}`, stem.name, [stem.index]),
        ...original(kind),
      })),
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
  master === 0 ||
  [...groups, ...tracks].some(
    (one) => one.solo || (!one.original && (one.muted || one.level === 0)),
  );

/** Qué le toca a cada cosa que suena, una vez sumado todo lo que la afecta. */
export interface Levels {
  /** El volumen general, para la banda y para lo que orienta a los músicos. */
  master: { band: number; guides: number };
  click: Output;
  pad: Output;
  stems: Output[];
}
export interface Output {
  gain: number;
  route: Route;
}

/** Con `rescue` el pad suena aunque esté callado en la mezcla: es lo único que queda. */
export function levels(mix: Mix, stems: number, rescue = false): Levels {
  const { master, groups, tracks } = mix;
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
    // Si el click va solo por su lado, bajar lo que oye la gente no se lo saca a los músicos.
    master: { band: loudness(master), guides: guidesApart(mix) ? 1 : loudness(master) },
    click: own("click"),
    pad: { ...pad, gain: rescue ? mixed || loudness(OWN_LEVEL) : mixed },
    stems: Array.from({ length: stems }, () => ({ gain: 0, route: STEREO })),
  };
  for (const track of tracks) {
    const [stem] = track.stems as [number];
    const group = groups.find((other) => other.stems.includes(stem)) as Channel;
    const solo = track.solo || group.solo;
    const left = track.original || (alone && !isGuide(group.id));
    const silent = track.muted || group.muted || (left && !solo);
    result.stems[stem] = {
      gain: silent ? 0 : loudness(track.level) * loudness(group.level),
      // La original es para los músicos: va por donde ellos oyen el click.
      route: track.original ? result.click.route : track.route,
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
  return [...mix.groups, ...mix.tracks].every(
    (one, index) =>
      one.original ||
      sameRoute(one.route, ([...wanted.groups, ...wanted.tracks][index] as Channel).route),
  );
};

/** Lo que más se usa con un solo cable: quien toca oye el click y la iglesia no. */
const APART = (id: string): Route => (isGuide(id) ? LEFT : RIGHT);

export const isClickApart = (mix: Mix) => isArranged(mix, APART);
export const setClickApart = (mix: Mix, on: boolean) => arrange(mix, on ? APART : () => STEREO);

/** Lo que orienta a los músicos sale por un lado, y por ese lado no sale nada más. */
export function guidesApart({ groups, tracks }: Mix): boolean {
  const guide = groups.find(({ id }) => id === "guide");
  // Cada pista, y lo que no tiene ninguna: el click y el pad.
  const all = [
    ...groups.filter(({ stems }) => stems.length === 0),
    ...tracks.filter(({ original }) => !original),
  ];
  const guides = all.filter(
    ({ id, stems }) => isGuide(id) || guide?.stems.includes(stems[0] as number),
  );
  const uses = (channels: readonly Channel[], side: "left" | "right") =>
    channels.some((one) => sides(one)[side]);
  const band = all.filter((one) => !guides.includes(one));
  const [left, right] = [uses(guides, "left"), uses(guides, "right")];
  return left !== right && !uses(band, left ? "left" : "right");
}

/** De a cuánto sube o baja el click con un toque: unos dos decibeles. */
const STEP = 0.1;

/** El click un poco más fuerte o más bajo. Si estaba callado, para arriba vuelve a oírse. */
export function nudgeClick(mix: Mix, by: 1 | -1): Mix {
  const { level, muted } = mix.groups.find(({ id }) => id === "click") as Channel;
  if (muted) return by > 0 ? change(mix, "click", { muted: false }) : mix;
  const next = Math.min(LOUDEST, Math.max(0, level + by * STEP));
  return change(mix, "click", { level: Math.round(next * 100) / 100 });
}

/** Los que están solos: mientras haya uno, lo demás está callado. */
export const alone = ({ groups, tracks }: Mix) => [...groups, ...tracks].filter((one) => one.solo);

export function withoutSolo(mix: Mix): Mix {
  const off = (one: Channel) => ({ ...one, solo: false });
  return { ...mix, groups: mix.groups.map(off), tracks: mix.tracks.map(off) };
}

const KEY = "mezcla";

/** Lo que depende de quién toca, y no de cómo se grabó cada canción. */
const COMMON = new Set(["click", "pad", "guide"]);

type Saved = Record<string, unknown>;
const channelsOf = (key: string): Saved => {
  const saved = recall(key);
  return isRecord(saved) && isRecord(saved.channels) ? saved.channels : {};
};
const pack = ({ left, right }: Route) => [left, right];

/**
 * Guarda la mezcla en este equipo. El volumen de cada instrumento es de esta canción. Los lados, la
 * perilla general, el click, el pad y la guía valen para todas: dependen de cómo está conectado el equipo
 * y de quién toca.
 *
 * Lo que está solo no se guarda: al volver parecería que falta la banda.
 */
export function saveMix(song: Song, { master, groups, tracks }: Mix) {
  const all = channelsOf(KEY);
  const own: Saved = {};
  for (const { id, level, muted, route, stems, original } of groups) {
    const members = tracks.filter((track) => stems.includes(track.stems[0] as number));
    const together = members.every((track) => sameRoute(track.route, route));
    const before = all[id];
    // Si en esta canción van repartidas, para las demás la familia sigue como estaba.
    const side = together ? pack(route) : isRecord(before) ? before.route : undefined;
    if (!original) all[id] = COMMON.has(id) ? { level, muted, route: side } : { route: side };
    if (!COMMON.has(id)) own[id] = { level, muted };
    for (const track of members) {
      const { level, muted, route } = track;
      own[track.id] = { level, muted, ...(!together && { route: pack(route) }) };
    }
  }
  remember(KEY, { master, channels: all });
  remember(`${KEY} ${song.id}`, { channels: own });
}

/** La mezcla de la última vez, o la de fábrica para lo que no esté. */
export function savedMix(song: Song): Mix {
  const mix = freshMix(song);
  const all = channelsOf(KEY);
  const own = channelsOf(`${KEY} ${song.id}`);
  const restore = (one: Channel, volume: unknown, side: Route | undefined): Channel => ({
    ...one,
    ...(isRecord(volume) && {
      level: isLevel(volume.level) ? volume.level : one.level,
      muted: volume.muted === true,
    }),
    route: side ?? one.route,
  });
  /** Una familia que no había aparecido en ninguna canción sale por donde salen las demás. */
  const usual = (id: string): Route | undefined => {
    const known = Object.keys(all).filter((other) => isGuide(other) === isGuide(id));
    const [first, ...rest] = known.flatMap((other) => sideOf(all[other]) ?? []);
    return first && rest.every((side) => sameRoute(side, first)) ? first : undefined;
  };
  const groups = mix.groups.map((group) => {
    const { id } = group;
    return restore(group, (COMMON.has(id) ? all : own)[id], sideOf(all[id]) ?? usual(id));
  });
  const tracks = mix.tracks.map((track) => {
    const family = groups.find((group) => group.stems.includes(track.stems[0] as number));
    return restore(track, own[track.id], sideOf(own[track.id]) ?? family?.route);
  });
  const general = recall(KEY);
  return {
    master: isRecord(general) && isLevel(general.master) ? general.master : mix.master,
    groups: groups.map((group) => follow(group, tracks)),
    tracks,
  };
}

/** Lo que se guardó de una canción que ya no está. */
export const forgetMix = (id: string) => remember(`${KEY} ${id}`, null);

const isRecord = (value: unknown): value is Saved => typeof value === "object" && value !== null;
const isLevel = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= LOUDEST;

function sideOf(saved: unknown): Route | undefined {
  if (!isRecord(saved) || !Array.isArray(saved.route)) return undefined;
  const [left, right] = saved.route;
  return [STEREO, LEFT, RIGHT].find((known) => sameRoute(known, { left, right }));
}

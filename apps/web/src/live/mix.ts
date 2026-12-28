import { LEFT, RIGHT, STEREO } from "../audio/deck";
import { outputs as inUse } from "../audio/outputs";
import type { Route } from "../audio/protocol";
import type { Song, Stem } from "../song/demo";
import { recall, remember } from "../ui/memory";
import { isRoute, pair, pairOf, single, spread, type Taken } from "./spread";
import { codeChannel } from "./timecode";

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

/** Quién anuncia las partes: la voz que trae la canción, o la de la app. */
export type Voice = "song" | "app";

export interface Mix {
  master: number;
  /** Lo que se sube o se baja esta canción entera, para que suene pareja con las demás. En 1, como se grabó. */
  trim: number;
  voice: Voice;
  /** El click, el pad, la voz guía y cada familia de instrumentos. */
  groups: readonly Channel[];
  /** Cada instrumento por separado. */
  tracks: readonly Channel[];
  /** Se le hace caso a lo que cambia en cada parte. No se guarda: la próxima vez, sí. */
  scenes: boolean;
  /** Por cuántos canales sale. Más de dos, con una consola por USB: ahí cada cosa va por el suyo. */
  outputs: number;
  /** El que se queda con el código de tiempo. */
  taken: Taken;
}

/** Cada cosa sale por sus canales de la consola, y no por la izquierda o la derecha. */
export const isSpreadOut = ({ outputs }: Pick<Mix, "outputs">) => outputs > 2;

/** Hasta dónde sube una perilla: unos 4 decibeles por encima de lo grabado. */
export const LOUDEST = 1.25;
/** Hasta dónde se sube o se baja una canción entera: seis decibeles para cada lado. */
export const TRIMS = { least: 0.7, most: 1.4 };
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
  voices: "Voces",
  other: "Otros",
  /** La canción entera en un solo archivo. */
  reference: "Original",
};

/** Las que orientan a los músicos. No las calla el "solo" de otra ni bajar la banda. */
const GUIDES = new Set(["click", "guide"]);
export const isGuide = (id: string) => GUIDES.has(id);

const STEM = "stem:";
/** De qué pista de la canción es la perilla. */
export const stemOf = ({ id }: Pick<Channel, "id">) => id.slice(STEM.length);

const kindOf = (stem: Stem) => (stem.kind in GROUPS ? stem.kind : "other");
const plain = (id: string, name: string, stems: readonly number[], level = 1): Channel => ({
  id,
  name,
  level,
  route: STEREO,
  muted: false,
  solo: false,
  stems,
});

/** Por dónde sale cada familia si nadie eligió otra cosa. */
const usually = (outputs: number, taken: Taken) =>
  outputs > 2 ? spread(outputs, taken) : () => STEREO;

/** Trae su propia voz guía. */
export const isGuided = ({ stems }: Pick<Song, "stems">) =>
  stems.some(({ kind }) => kind === "guide");

export function freshMix(
  song: Song,
  voice: Voice = isGuided(song) ? "song" : "app",
  outputs = inUse(),
  taken = codeChannel(outputs),
): Mix {
  const usual = usually(outputs, taken);
  const channel = (id: string, name: string, stems: readonly number[], level?: number) => ({
    ...plain(id, name, stems, level),
    route: usual(id),
  });
  // El click del multitrack no aparece: suena el del motor, que sigue marcando aunque se salte. Lo mismo la
  // voz que traiga, si anuncia la de la app.
  const replaced = (kind: string) => kind === "click" || (kind === "guide" && voice === "app");
  const stems = song.stems.flatMap((stem, index) =>
    replaced(stem.kind) ? [] : [{ ...stem, index, kind: kindOf(stem) }],
  );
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
    trim: 1,
    voice,
    scenes: true,
    outputs,
    taken,
    groups: [
      channel("click", "Click", [], OWN_LEVEL),
      channel("pad", "Pad", [], OWN_LEVEL),
      ...families
        .filter(({ kind, own }) => kind === "guide" || own.length > 0)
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
        ...plain(`${STEM}${stem.id}`, stem.name, [stem.index]),
        route: usual(kind),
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
  const { groups, tracks, ...rest } = freshMix(song, mix.voice, mix.outputs, mix.taken);
  const keep = (fresh: readonly Channel[], from: readonly Channel[]) =>
    fresh.map((one) => ({
      ...one,
      route: from.find((other) => other.id === one.id)?.route ?? one.route,
    }));
  return {
    ...rest,
    trim: mix.trim,
    groups: keep(groups, mix.groups),
    tracks: keep(tracks, mix.tracks),
  };
}

/**
 * Hay algo que no se va a oír: conviene saberlo antes de tocar. La voz de la app no cuenta: hay quien no la
 * quiere nunca, y el aviso le quedaría siempre prendido.
 */
export const isHushed = ({ master, groups, tracks }: Mix) =>
  master === 0 ||
  [...groups, ...tracks].some(
    (one) =>
      one.solo ||
      (!one.original && !(one.id === "guide" && isOwn(one)) && (one.muted || one.level === 0)),
  );

/** Qué le toca a cada cosa que suena, una vez sumado todo lo que la afecta. */
export interface Levels {
  /** El volumen general, para la banda y para lo que orienta a los músicos. */
  master: { band: number; guides: number };
  click: Output;
  pad: Output;
  /** La voz de la app. Si anuncia la de la canción, es para cuando esa se equivocaría. */
  voice: Output;
  stems: Output[];
}
export interface Output {
  gain: number;
  route: Route;
}

/** Con `rescue` el pad suena aunque esté callado en la mezcla: es lo único que queda. */
export function levels(mix: Mix, stems: number, rescue = false): Levels {
  const { master, groups, tracks } = mix;
  const whole = loudness(mix.trim);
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
    voice: own("guide"),
    stems: Array.from({ length: stems }, () => ({ gain: 0, route: STEREO })),
  };
  for (const track of tracks) {
    const [stem] = track.stems as [number];
    const group = groups.find((other) => other.stems.includes(stem)) as Channel;
    const solo = track.solo || group.solo;
    const left = track.original || (alone && !isGuide(group.id));
    const silent = track.muted || group.muted || (left && !solo);
    result.stems[stem] = {
      // Lo que orienta a los músicos no depende de qué tan fuerte se grabó la canción.
      gain: silent
        ? 0
        : loudness(track.level) * loudness(group.level) * (isGuide(group.id) ? 1 : whole),
      // La original es para los músicos: va por donde ellos oyen el click.
      route: track.original ? result.click.route : track.route,
    };
  }
  // Donde se oye la de la canción, y como se la oye.
  const guide = groups.find(({ id }) => id === "guide") as Channel;
  const [first, ...others] = guide.stems.map((stem) => result.stems[stem] as Output);
  if (first)
    result.voice = others.reduce((one, other) => (other.gain > one.gain ? other : one), first);
  return result;
}

/** No es de la canción: lo hace la app. El click, el pad y su voz. */
export const isOwn = ({ stems }: Channel) => stems.length === 0;

/** Cuánto se oye de un canal, contando lo que lo calla desde otro lado: su familia, o el solo de otro. */
export type Heard = "all" | "some" | "none";

export function heard({ click, pad, voice, stems }: Levels, channel: Channel): Heard {
  const own: Record<string, Output> = { click, pad, guide: voice };
  const outputs = isOwn(channel) ? [own[channel.id]] : channel.stems.map((stem) => stems[stem]);
  const quiet = outputs.filter((one) => !one?.gain).length;
  if (quiet === 0) return "all";
  return quiet < outputs.length ? "some" : "none";
}

export const sameRoute = (a: Route, b: Route) => a.left === b.left && a.right === b.right;

/**
 * Los lados por los que sale. En una familia, cada lado cuenta si lo usan todas sus pistas. Con una consola de muchos
 * canales, son los dos del par que le tocó.
 */
export function sides({ route }: Pick<Channel, "route">): { left: boolean; right: boolean } {
  return { left: route.left % 2 === 0, right: route.right % 2 === 1 };
}

/** Prende o apaga un lado. Nunca quedan los dos apagados: para callar algo está el silencio. */
export function toggleSide(route: Route, side: "left" | "right"): Route {
  const on = sides({ route });
  const first = pairOf(route);
  if (!on[side]) return pair(first);
  return single(side === "left" ? first + 1 : first);
}

/** Cambia una perilla. El lado de una familia es el de todas sus pistas, y al revés. */
export function change(before: Mix, id: string, changes: Partial<Channel>): Mix {
  const { route: side } = changes;
  // Si iban por el mismo lado, la voz guía sigue al click: olvidada en el otro, la oiría la iglesia.
  const along = side && id === "click" && isAlong(before);
  const mix = along ? change(before, "guide", { route: side }) : before;
  const apply = (one: Channel) => (one.id === id ? { ...one, ...changes } : one);
  const groups = mix.groups.map(apply);
  const tracks = mix.tracks.map(apply);
  if (!side) return { ...mix, groups, tracks };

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

/** La voz guía sale por donde sale el click. */
function isAlong({ groups }: Mix): boolean {
  const [click, guide] = groups.filter(({ id }) => isGuide(id)) as [Channel, Channel];
  return sameRoute(click.route, guide.route);
}

/** Si todas las pistas de una familia salen por el mismo lado, la familia también. */
function follow(group: Channel, tracks: readonly Channel[]): Channel {
  const [first, ...rest] = tracks.filter((track) => group.stems.includes(track.stems[0] as number));
  if (!first) return group;
  const together = rest.every((track) => sameRoute(track.route, first.route));
  return { ...group, route: together ? first.route : pair(pairOf(first.route)) };
}

/** Por dónde sale. Nada, si es una familia y sus pistas van cada una por su lado. */
export function routeOf({ tracks }: Mix, { stems, route }: Channel): Route | null {
  const own = tracks.filter((track) => stems.includes(track.stems[0] as number));
  return own.every((track) => sameRoute(track.route, route)) ? route : null;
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

/** Lo que orienta a los músicos sale por su lado, y por ahí no sale nada más. */
export const guidesApart = (mix: Mix) => mixedUp(mix).length === 0;

/** Lo que sale por el mismo canal que el click o la voz guía: donde se lo oiga, se los oye también a ellos. */
export function mixedUp({ groups, tracks }: Mix): Channel[] {
  const guide = groups.find(({ id }) => id === "guide");
  const all = [...groups.filter(isOwn), ...tracks.filter(({ original }) => !original)];
  const guides = all.filter(
    ({ id, stems }) => isGuide(id) || guide?.stems.includes(stems[0] as number),
  );
  const taken = new Set(guides.flatMap(({ route }) => [route.left, route.right]));
  return all.filter(
    (one) => !guides.includes(one) && (taken.has(one.route.left) || taken.has(one.route.right)),
  );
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

export const MIX = "mezcla";

/** Lo que depende de quién toca, y no de cómo se grabó cada canción. */
const COMMON = new Set(["click", "pad", "guide"]);

type Saved = Record<string, unknown>;
const channelsOf = (key: string): Saved => {
  const saved = recall(key);
  return isRecord(saved) && isRecord(saved.channels) ? saved.channels : {};
};
const pack = ({ left, right }: Route) => [left, right];
/** Dónde se guarda. Con otra cantidad de canales es otra consola, o el cable de siempre: cada una recuerda la suya. */
const placeOf = (outputs: number) => (outputs > 2 ? `route${outputs}` : "route");

/** Lo guardado sin ese dato: lo de las otras consolas queda. */
function without(saved: unknown, place: string): Saved {
  if (!isRecord(saved)) return {};
  const { [place]: _, ...rest } = saved;
  return rest;
}

/**
 * Guarda la mezcla en este equipo. El volumen de cada instrumento es de esta canción. Los lados, la
 * perilla general, el click, el pad y la guía valen para todas: dependen de cómo está conectado el equipo
 * y de quién toca.
 *
 * Lo que está solo no se guarda: al volver parecería que falta la banda.
 */
export function saveMix(song: Song, { master, trim, voice, groups, tracks, outputs }: Mix) {
  const all = channelsOf(MIX);
  const place = placeOf(outputs);
  // Lo que ahora no está en la mezcla queda guardado: la voz de la canción, si anuncia la de la app.
  const own: Saved = { ...channelsOf(`${MIX} ${song.id}`) };
  for (const { id, level, muted, route, stems, original } of groups) {
    const members = tracks.filter((track) => stems.includes(track.stems[0] as number));
    const together = members.every((track) => sameRoute(track.route, route));
    // Si en esta canción van repartidas, para las demás la familia sigue como estaba.
    const side = together && { [place]: pack(route) };
    const before = isRecord(all[id]) ? all[id] : {};
    if (!original) all[id] = { ...before, ...(COMMON.has(id) && { level, muted }), ...side };
    if (!COMMON.has(id)) own[id] = { level, muted };
    for (const track of members) {
      const { level, muted, route } = track;
      const kept = without(own[track.id], place);
      own[track.id] = { ...kept, level, muted, ...(!together && { [place]: pack(route) }) };
    }
  }
  remember(MIX, { master, channels: all });
  const chosen = isGuided(song) && voice === "app";
  remember(`${MIX} ${song.id}`, { channels: own, trim, ...(chosen && { voice }) });
}

/** La canción entera, más fuerte o más baja. Una que ya tiene la suya se queda con esa. */
export function evenOut(id: string, trim: number) {
  const saved = recall(`${MIX} ${id}`);
  const before = isRecord(saved) ? saved : {};
  if (!isTrim(before.trim)) remember(`${MIX} ${id}`, { channels: {}, ...before, trim });
}

/**
 * La mezcla de una canción nueva hecha con pistas de otras: como estaba cada una en la primera que la tiene. Se
 * calla la que estaba callada en todas, que es la que toca alguien de la banda.
 */
export function inheritMix(
  song: string,
  tracks: readonly { id: string; from: readonly (readonly [song: string, track: string])[] }[],
) {
  const own = tracks.map(({ id, from }): [string, Saved] => {
    const before = from.map(([other, track]) => {
      const saved = channelsOf(`${MIX} ${other}`)[track];
      return isRecord(saved) ? saved : {};
    });
    const level = before[0]?.level;
    const muted = before.length > 0 && before.every((one) => one.muted === true);
    return [id, { level: isLevel(level) ? level : 1, muted }];
  });
  remember(`${MIX} ${song}`, { channels: Object.fromEntries(own) });
}

/** Quién anuncia en esta canción. Si trae su voz, es esa mientras no se elija otra cosa. */
function savedVoice(song: Song): Voice | undefined {
  const saved = recall(`${MIX} ${song.id}`);
  return isRecord(saved) && saved.voice === "app" ? "app" : undefined;
}

/** La mezcla de la última vez, o la de fábrica para lo que no esté. */
export function savedMix(song: Song, voice = savedVoice(song), outputs = inUse()): Mix {
  const mix = freshMix(song, voice, outputs);
  const sideOf = (saved: unknown) => routeIn(saved, outputs, mix.taken);
  const all = channelsOf(MIX);
  const own = channelsOf(`${MIX} ${song.id}`);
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
    if (isSpreadOut(mix)) return undefined;
    const known = Object.keys(all).filter((other) => isGuide(other) === isGuide(id));
    const [first, ...rest] = known.flatMap((other) => sideOf(all[other]) ?? []);
    return first && rest.every((side) => sameRoute(side, first)) ? first : undefined;
  };
  const groups = mix.groups.map((group) => {
    const { id } = group;
    const known = (COMMON.has(id) ? all : own)[id];
    // Puede haber quedado guardado solo por dónde sale.
    const heard = isRecord(known) && "muted" in known;
    const volume = id === "guide" && !heard ? asClick(all.click) : known;
    return restore(group, volume, sideOf(all[id]) ?? usual(id));
  });
  const tracks = mix.tracks.map((track) => {
    const family = groups.find((group) => group.stems.includes(track.stems[0] as number));
    return restore(track, own[track.id], sideOf(own[track.id]) ?? family?.route);
  });
  const general = recall(MIX);
  const saved = recall(`${MIX} ${song.id}`);
  return {
    ...mix,
    trim: isRecord(saved) && isTrim(saved.trim) ? saved.trim : mix.trim,
    master: isRecord(general) && isLevel(general.master) ? general.master : mix.master,
    groups: groups.map((group) => follow(group, tracks)),
    tracks,
  };
}

/** Una voz que nunca se oyó en este equipo. Si tienen callado el click, no puede aparecer en los parlantes. */
const asClick = (click: unknown) => ({
  muted: isRecord(click) && (click.muted === true || click.level === 0),
});

/** Cambia quién anuncia las partes. Lo demás queda igual, y la voz de la canción vuelve como estaba. */
export function withVoice(mix: Mix, song: Song, voice: Voice): Mix {
  const { groups, tracks } = savedMix(song, voice, mix.outputs);
  const keep = (next: readonly Channel[], now: readonly Channel[]) =>
    next.map((one) => ({ ...one, ...now.find(({ id }) => id === one.id), stems: one.stems }));
  return { ...mix, voice, groups: keep(groups, mix.groups), tracks: keep(tracks, mix.tracks) };
}

/** Lo que se guardó de una canción que ya no está. */
export const forgetMix = (id: string) => remember(`${MIX} ${id}`, null);

const isRecord = (value: unknown): value is Saved => typeof value === "object" && value !== null;
const isLevel = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= LOUDEST;
const isTrim = (value: unknown): value is number =>
  typeof value === "number" && value >= TRIMS.least && value <= TRIMS.most;

function routeIn(saved: unknown, outputs: number, taken: Taken): Route | undefined {
  const found = isRecord(saved) && saved[placeOf(outputs)];
  if (!Array.isArray(found)) return undefined;
  const [left, right] = found;
  return isRoute({ left, right }, outputs, taken) ? { left, right } : undefined;
}

/** Por dónde sale cada familia con esa consola, para elegirlo antes de abrir una canción. */
export function savedRoutes(outputs: number): (id: string) => Route {
  const all = channelsOf(MIX);
  const taken = codeChannel(outputs);
  const usual = usually(outputs, taken);
  return (id) => routeIn(all[id], outputs, taken) ?? usual(id);
}

/** Cambia por dónde sale una familia en todas las canciones. Sin decir cuál, todas vuelven al reparto de la app. */
export function saveRoutes(outputs: number, id?: string, route?: Route): boolean {
  const saved = recall(MIX);
  const place = placeOf(outputs);
  const channels = Object.fromEntries(
    Object.entries(channelsOf(MIX)).map(([name, one]) => [name, id ? one : without(one, place)]),
  );
  if (id && route) {
    channels[id] = { ...(isRecord(channels[id]) && channels[id]), [place]: pack(route) };
  }
  return remember(MIX, { ...(isRecord(saved) && saved), channels });
}

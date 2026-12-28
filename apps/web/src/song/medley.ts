/**
 * Un medley: partes de varias canciones, una atrás de la otra. Se unen una sola vez en pistas nuevas, y desde ahí es
 * una canción como cualquiera: se la toca, se le cambia el tono, va en un repertorio o a otro equipo.
 */
import type { Joint } from "../audio/media-host";
import type { Cut } from "../audio/protocol";
import { arrange, LONGEST_NAME, OF_SONG, type Part } from "./arrangement";
import type { Line, Song } from "./demo";
import { gridOf, mainTempo, type Placed, pulse, unitsOf } from "./grid";
import { notesOf } from "./key";
import { AS_RECORDED, type Facts, inManner, isFar, type Manner, speedTo } from "./manner";
import {
  arrangementsOf,
  bandOf,
  cutShort,
  NO_TEMPO,
  type Outlines,
  playing,
  type Recording,
  spanOf,
  type Track,
  toSong,
  unpack,
} from "./recording";
import type { Item } from "./scene";
import { filesIn } from "./versions";

/** Una canción de la que se sacan partes, y cómo se la toca ahí. */
export interface Donor {
  id: string;
  title: string;
  manner: Manner;
}

/** Una parte de una de ellas, por los compases donde está: el nombre se lo pueden cambiar. */
export interface Piece {
  /** Cuál de las canciones, por su lugar. */
  song: number;
  bar: number;
  bars: number;
}

/** Con qué se armó. Queda guardado para poder cambiarlo. */
export interface Medley {
  songs: readonly Donor[];
  pieces: readonly Piece[];
}

/** Más canciones que estas no entran en la pantalla, ni en ningún medley. */
export const MOST_SONGS = 12;
export const LONGEST_MEDLEY_TITLE = 100;

/** Qué parte es hoy. Si la cortaron de otra manera, la que ahora tiene ese compás. */
export const partIn = ({ parts }: Pick<Recording, "parts">, { bar }: Pick<Piece, "bar">): number =>
  Math.max(
    0,
    parts.findLastIndex((part) => part.bar <= bar),
  );

/** Una parte de una canción, para sumarla. */
export function pieceOf(recording: Recording, song: number, part: number): Piece {
  const [bar, to] = spanOf(recording, part);
  return { song, bar, bars: to - bar };
}

/** Las pistas que van al medley: la banda. El click y la voz que anuncia los pone la app. */
export function joinable(recording: Pick<Recording, "tracks">): readonly Track[] {
  const all = playing(recording);
  const heard = all.filter(bandOf(all));
  return heard.filter(({ kind }) => kind !== "click" && kind !== "guide");
}

/** El tono y el tempo de una canción, tal como se grabó. */
export const factsOf = (recording: Pick<Recording, "key" | "tempo">): Omit<Facts, "seconds"> => ({
  key: recording.key,
  tempo: pulse(mainTempo(recording.tempo) ?? NO_TEMPO),
});

/**
 * Cómo conviene que vaya una canción al lado de otra: en el mismo tono y al mismo tempo. Si quedaría muy lejos de lo
 * grabado, como la tocan siempre.
 */
export function matched(recording: Recording, like: Omit<Facts, "seconds">): Manner {
  const usual = recording.manner ?? AS_RECORDED;
  const { key, tempo } = factsOf(recording);
  const [here, there] = [notesOf(key), notesOf(like.key)];
  const up = here === null || there === null ? null : ((there - here + 18) % 12) - 6;
  const speed = speedTo(tempo, Math.round(like.tempo));
  return {
    shift: up === null || isFar({ shift: up, speed: 1 }) ? usual.shift : up,
    speed: isFar({ shift: 0, speed }) || !near(tempo * speed, like.tempo) ? usual.speed : speed,
  };
}
const near = (one: number, other: number) => Math.abs(one - other) < 1;

/** Qué tan fuerte suena la banda en lo más fuerte de la canción. En 0, no se sabe. */
export function loudness(recording: Pick<Recording, "tracks">, outlines: Outlines): number {
  const band = new Set(joinable(recording).map(({ id }) => id));
  const heard = outlines.filter((_, index) => band.has(recording.tracks[index]?.id ?? ""));
  const points = Math.max(0, ...heard.map((outline) => outline.length));
  const power = Float64Array.from({ length: points }, (_, point) =>
    heard.reduce((sum, outline) => sum + unpack(outline[point] ?? 0) ** 2, 0),
  ).sort();
  return Math.sqrt(power[Math.floor(points * LOUD)] ?? 0);
}
/** Lo más fuerte es lo que solo se pasa la décima parte del tiempo: un golpe suelto no cuenta. */
const LOUD = 0.9;

/** Lo que hay que subir o bajar una canción para que suene pareja con la primera. */
export const evened = (own: number, first: number) =>
  own > 0 && first > 0 ? Math.min(MOST, Math.max(1 / MOST, first / own)) : 1;
/** Seis decibeles. Una diferencia más grande no es de volumen: es otra clase de grabación. */
const MOST = 2;

/** Una canción de la que salen partes, con lo que hace falta para unirla. */
export interface Ingredient {
  recording: Recording;
  manner: Manner;
  gain: number;
}

/** Una pista del medley: con qué archivos se hace y qué pedazo va en cada lugar. */
export interface Slot extends Pick<Track, "id" | "name" | "kind" | "damaged"> {
  files: readonly string[];
  pieces: readonly Joint[];
  /** Cuál es en cada canción. */
  from: readonly (readonly [song: string, track: string])[];
}

/** Todo lo que se sabe del medley antes de unir el sonido. */
export interface Plan
  extends Pick<
    Recording,
    | ("key" | "sampleRate" | "sound" | "tempo" | "bars" | "pickup")
    | ("parts" | "order" | "lines" | "chords")
  > {
  /** Cuadros que dura cada pista. */
  frames: number;
  slots: readonly Slot[];
}

/** Partes seguidas de una misma canción, ya en su lugar. */
interface Run {
  song: number;
  /** Solo esas partes, como si se las fuera a tocar. */
  made: Song;
  /** Las que son, por su lugar en la canción. */
  order: readonly number[];
  /** Se oye antes de su primer compás, en cuadros de su grabación. */
  lead: number;
  /** El cuadro del medley donde cae un cuadro de `made`. */
  at(frame: number): number;
}

/** Silencio antes de que empiece: nadie lo oye, y hace falta si las cuentas caen un cuadro antes. */
const MARGIN = 0.1;
/** Cuadros que se puede apartar un compás por redondear. */
const SLACK = 2;

const startOf = ({ made }: Run) => made.sections[0]?.start ?? 0;
const endOf = ({ made }: Run) => made.sections.at(-1)?.end ?? 0;

/** Junta las partes que en el medley van seguidas y son de la misma canción. */
function runsOf(songs: readonly Ingredient[], pieces: readonly Piece[], rate: number): Run[] {
  const grouped: { song: number; order: number[] }[] = [];
  for (const piece of pieces) {
    const { recording } = songs[piece.song] as Ingredient;
    const last = grouped.at(-1);
    const part = partIn(recording, piece);
    if (last?.song === piece.song) last.order.push(part);
    else grouped.push({ song: piece.song, order: [part] });
  }
  const runs: Run[] = [];
  let next = 0;
  for (const { song, order } of grouped) {
    const { recording, manner } = songs[song] as Ingredient;
    const whole = inManner(toSong(recording), manner);
    const made = arrange(whole, { parts: arrangementsOf(recording).parts, order });
    const ratio = rate / made.timeline.sampleRate;
    const start = made.sections[0]?.start ?? 0;
    const before = runs.at(-1);
    // Si se adelanta más de lo que dura lo de antes, no hay sobre qué oírla.
    const room = before ? before.at(endOf(before)) - before.at(startOf(before)) : Number.MAX_VALUE;
    const lead = start * ratio < room ? start : 0;
    const from = before ? next : Math.ceil(lead * ratio + MARGIN * rate);
    const at = (frame: number) => from + Math.round((frame - start) * ratio);
    runs.push({ song, made, order, lead, at });
    next = at(made.sections.at(-1)?.end ?? 0);
  }
  return runs;
}

/** Los pedazos de cada canción, uno atrás del otro. Van iguales en todas sus pistas. */
function cutsOf(runs: readonly Run[], songs: readonly Ingredient[], rate: number) {
  return runs.flatMap((run, index) => {
    const { made, song, order, lead, at } = run;
    const { recording, gain } = songs[song] as Ingredient;
    const { sampleRate, length, fadeFrom } = made.timeline;
    const following = runs[index + 1];
    const start = startOf(run);
    const [first, ...others] = made.timeline.cuts as [Cut, ...Cut[]];
    // Lo que se adelanta y no se va a oír no entra.
    const skipped = start - lead - first.at;
    const cuts = [{ at: first.at + skipped, from: first.from + skipped }, ...others];
    // Lo último de una canción se deja sonar sobre lo que sigue. En otra parte vendría algo que no va.
    const rings = order.at(-1) === recording.parts.length - 1 && !cutShort(recording);
    return cuts.map((cut, which) => {
      const after = cuts[which + 1];
      const common = { song, at: at(cut.at), from: cut.from, gain };
      if (after) return { ...common, until: at(after.at), fades: 0 };
      if (following && !rings) {
        return { ...common, until: following.at(startOf(following) - following.lead), fades: 0 };
      }
      const fades = Math.round(((length - fadeFrom) * rate) / sampleRate);
      return { ...common, until: at(length), fades };
    });
  });
}

const LETTERS = /[^\p{L}\p{N}]+/gu;
const plain = (name: string) =>
  name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(LETTERS, " ").trim();

/** Una pista del medley, con la que va ahí de cada canción. */
interface Seat {
  name: string;
  kind: string;
  of: (Track | undefined)[];
}

/** La canción entera en un archivo acá hace de banda: como referencia no saldría por los parlantes. */
const kindIn = ({ kind }: Track) => (kind === "reference" ? "other" : kind);

/** Qué pista de cada canción va en cada una del medley: el bajo de una sigue en el bajo de la otra. */
export function seatsOf(songs: readonly Pick<Ingredient, "recording">[]): Seat[] {
  const seats: Seat[] = [];
  const between = " / ";
  for (const [index, { recording }] of songs.entries()) {
    const free = (track: Track, called: boolean) =>
      seats.find(
        ({ kind, name, of }) =>
          kind === kindIn(track) &&
          !of[index] &&
          (!called || name.split(between).some((one) => plain(one) === plain(track.name))),
      );
    const sit = (track: Track, seat: Seat, called: boolean) => {
      seat.of[index] = track;
      const both = `${seat.name}${between}${track.name}`;
      if (!called && both.length <= LONGEST_NAME) seat.name = both;
    };
    // Primero las que se llaman igual. Las demás van con las que queden de su familia.
    const left = joinable(recording).filter((track) => {
      const seat = free(track, true);
      if (seat) sit(track, seat, true);
      return !seat;
    });
    for (const track of left) {
      const seat = free(track, false);
      if (seat) sit(track, seat, false);
      else {
        const fresh: Seat = { name: track.name, kind: kindIn(track), of: [] };
        fresh.of[index] = track;
        seats.push(fresh);
      }
    }
  }
  return seats;
}

/** El principio de un título, hasta donde entre. Sin cortar una palabra, si se puede. */
function shortened(title: string, longest: number): string {
  if (title.length <= longest) return title;
  const cut = title.slice(0, longest + 1);
  const words = cut.slice(0, cut.lastIndexOf(" "));
  return (cut.includes(" ") ? words : title.slice(0, longest)).replace(/[\s,;:.–-]+$/, "");
}

/** Lo menos que dice algo de un título. */
const FEWEST_LETTERS = 4;

/** Si dos canciones tienen una parte que se llama igual, hay que saber de cuál es cada una. */
function namesOf(songs: readonly Ingredient[], pieces: readonly Piece[]): string[] {
  const all = pieces.map(({ song, bar }) => {
    const { recording } = songs[song] as Ingredient;
    return { song, name: recording.parts[partIn(recording, { bar })]?.name ?? "" };
  });
  return all.map(({ song, name }) => {
    const shared = all.some((one) => one.song !== song && plain(one.name) === plain(name));
    const room = LONGEST_NAME - name.length - OF_SONG.length;
    if (!shared || room < FEWEST_LETTERS) return name;
    return `${name}${OF_SONG}${shortened((songs[song] as Ingredient).recording.title, room)}`;
  });
}

/** Qué hay que unir, dónde cae cada cosa y cómo queda contada la canción. */
export function planned(songs: readonly Ingredient[], pieces: readonly Piece[]): Plan {
  const rate = (songs[pieces[0]?.song ?? 0] as Ingredient).recording.sampleRate;
  const runs = runsOf(songs, pieces, rate);
  const cuts = cutsOf(runs, songs, rate);
  const [first, final] = [runs[0] as Run, runs.at(-1) as Run];
  const { key } = first.made;

  const names = namesOf(songs, pieces);
  const parts: Part[] = [];
  const order: Item[] = [];
  const lines: Line[] = [];
  const chords: string[] = [];
  const placed: Placed[] = [];
  for (const run of runs) {
    const { recording } = songs[run.song] as Ingredient;
    const { sections, timeline } = run.made;
    // El pad es uno solo, y va en el tono de la primera: sobre otro tono chocaría.
    const clashes = notesOf(key) !== notesOf(run.made.key);
    for (const [turn, section] of sections.entries()) {
      const bar = chords.length;
      const name = names[parts.length] ?? section.name;
      // Los golpes que se adelanta la primera ya vienen contados; si acá no se la oye antes, ninguno.
      const early = turn === 0 && run.lead === 0 ? 0 : section.early;
      order.push(clashes ? { part: parts.length, scene: { pad: false } } : parts.length);
      parts.push({ bar, name, kind: section.kind, early, color: section.color });
      lines.push(...section.lines.map((line) => ({ ...line, bar: bar + line.bar })));
      chords.push(...section.chords);
      const [from] = spanOf(recording, run.order[turn] as number);
      const units = unitsOf(recording.tempo, recording.first + from, section.bars);
      const beats = timeline.beats.filter(
        ({ frame }) => frame >= section.start && frame < section.end,
      );
      let counted = -1;
      for (const { frame, downbeat } of beats) {
        if (downbeat) {
          counted++;
          const beatUnit = units[counted] ?? 4;
          placed.push({ start: run.at(frame) / rate, beats: 1, beatUnit });
        } else {
          const last = placed.at(-1);
          if (last) last.beats++;
        }
      }
    }
  }
  const end = final.at(endOf(final));
  const frames = Math.max(end, ...cuts.map(({ until }) => until));
  const seats = seatsOf(songs);
  const files = songs.map(({ recording, manner }) => {
    const stems = joinable(recording);
    const made = filesIn(stems, manner);
    return new Map(stems.map(({ id }, index) => [id, made[index] as string]));
  });
  return {
    key,
    sampleRate: rate,
    frames,
    sound: {
      start: first.at(startOf(first) - first.lead) / rate,
      end: end / rate,
      fades: frames / rate,
    },
    tempo: gridOf(placed, end / rate, SLACK / rate),
    bars: chords.length,
    pickup: parts[0]?.early ?? 0,
    parts,
    order: order.every((item) => typeof item === "number") ? null : order,
    lines,
    chords,
    slots: seats.map(({ name, kind, of }, index) => {
      const nth = seats.slice(0, index).filter((seat) => seat.kind === kind).length;
      const own = songs.flatMap((_, song) => (of[song] ? [song] : []));
      return {
        id: `${kind}-${nth}`,
        name,
        kind,
        damaged: of.some((track) => track?.damaged),
        files: own.map((song) => files[song]?.get(of[song]?.id ?? "") ?? ""),
        from: own.map((song) => [(songs[song] as Ingredient).recording.id, (of[song] as Track).id]),
        pieces: cuts.flatMap(({ song, ...cut }) =>
          of[song] ? [{ ...cut, source: own.indexOf(song) }] : [],
        ),
      };
    }),
  };
}

/** Lo mismo, sin las canciones de las que no quedó ninguna parte. */
export function trimmed({ songs, pieces }: Medley): Medley {
  const used = songs.filter((_, index) => pieces.some(({ song }) => song === index));
  return {
    songs: used,
    pieces: pieces.map((piece) => ({
      ...piece,
      song: used.indexOf(songs[piece.song] as Donor),
    })),
  };
}

/** Cómo se llama, si no le ponen otro nombre. */
export const titled = (titles: readonly string[]) =>
  shortened(titles.join(" + "), LONGEST_MEDLEY_TITLE);

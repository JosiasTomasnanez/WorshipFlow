/** Pasar canciones de un equipo a otro por el wifi: qué hay en cada uno, qué falta y qué se dicen. */
import { sizeOf } from "../audio/storage";
import { library } from "../song/library";
import type { Recording } from "../song/recording";
import type { Setlist } from "../song/setlist";
import { setlists } from "../song/setlists";
import { mark, markOf } from "./backup";
import { type Check, flag, list, maybe, number, shape, text, whole } from "./checks";
import type { CopiedWord } from "./format";
import { carried, ownOf, packedVoice } from "./make-copy";

export interface OfferedSong {
  id: string;
  title: string;
  credits: string;
  /** Lo que ocupan sus pistas, en bytes. */
  size: number;
  /** Cambia si cambia cualquier cosa de la canción. Con el mismo en los dos equipos, es la misma. */
  mark: string;
}

export interface OfferedSetlist {
  id: string;
  name: string;
  date: string;
  mark: string;
  /** Sus canciones, y los órdenes que son solo para este repertorio. Vacío si van como siempre. */
  songs: readonly { id: string; orders: string }[];
}

/** Lo que hay en un equipo. */
export interface Offer {
  songs: readonly OfferedSong[];
  setlists: readonly OfferedSetlist[];
  /** La voz guía que grabaron. Vacío si no grabaron ninguna. */
  voice: string;
}

export function offerOf(
  songs: readonly { recording: Recording; own: object; size: number }[],
  lists: readonly Setlist[],
  voice: readonly CopiedWord[],
): Offer {
  const known = new Map(songs.map(({ recording }) => [recording.id, recording]));
  return {
    songs: songs.map(({ recording, own, size }) => {
      const { id, title, credits } = recording;
      const { others, ...plain } = carried(recording, []);
      // Sin ninguno es lo mismo que con la lista vacía, que queda de cuando hubo alguno.
      const known = others && others.length > 0 ? { ...plain, others } : plain;
      return { id, title, credits, size, mark: markOf(known, own) };
    }),
    setlists: lists.map((setlist) => {
      const { id, name, date, entries } = setlist;
      const inside = new Set(entries.flatMap((entry) => ("song" in entry ? entry.song : [])));
      const songs = [...inside].flatMap((song) => {
        const orders = known.get(song)?.others?.filter((one) => one.setlist === id) ?? [];
        return known.has(song) ? { id: song, orders: orders.length > 0 ? mark(orders) : "" } : [];
      });
      return { id, name, date, mark: mark([setlist, songs]), songs };
    }),
    voice: voice.length > 0 ? mark(voice) : "",
  };
}

export async function offerHere(): Promise<Offer> {
  const [songs, lists, voice] = await Promise.all([
    library.all(),
    setlists.all(),
    packedVoice().catch(() => []),
  ]);
  const weighed = songs.map(async (recording) => {
    const sizes = await Promise.all(recording.tracks.map(({ file }) => sizeOf(file)));
    const size = sizes.reduce((sum, size) => sum + size, 0);
    return { recording, own: ownOf(recording.id), size };
  });
  return offerOf(await Promise.all(weighed), lists, voice);
}

/** `new`: acá no está. `changed`: está, pero es distinta. */
export type Wanted<T> = T & { standing: "new" | "changed" };

const wanted = <T extends { id: string; mark: string }>(
  one: T,
  here: readonly T[],
): Wanted<T>[] => {
  const mine = here.find(({ id }) => id === one.id);
  if (mine?.mark === one.mark) return [];
  return [{ ...one, standing: mine ? "changed" : "new" }];
};

/** Los repertorios que acá faltan o son distintos. Los que ya pasaron no: para eso está la copia de todo. */
export const setlistsFor = (theirs: Offer, here: Offer, today: string) =>
  theirs.setlists
    .filter(({ date }) => !date || date >= today)
    .flatMap((one) => wanted(one, here.setlists));

/** Las canciones que acá faltan o son distintas. Un repertorio puede pedir una que ya está, por el orden en que va. */
export function songsFor(
  theirs: Offer,
  here: Offer,
  chosen: readonly OfferedSetlist[],
): Wanted<OfferedSong>[] {
  const reordered = new Set(
    chosen.flatMap(({ id, songs }) => {
      const mine = here.setlists.find((one) => one.id === id)?.songs;
      const now = (song: string) => mine?.find((one) => one.id === song)?.orders ?? "";
      return songs.filter((song) => song.orders !== now(song.id)).map((song) => song.id);
    }),
  );
  return theirs.songs.flatMap((song): Wanted<OfferedSong>[] => {
    const found = wanted(song, here.songs);
    if (found.length > 0 || !reordered.has(song.id)) return found;
    return [{ ...song, standing: "changed" }];
  });
}

/** Un archivo para traer: una canción con los repertorios que eligieron, o los repertorios solos. */
export interface Take {
  song: string | null;
  setlists: readonly string[];
  voice: boolean;
}

/** Va una canción por archivo: si se corta, las que ya llegaron quedan. */
export function takes(
  songs: readonly OfferedSong[],
  chosen: readonly OfferedSetlist[],
  voice: boolean,
): (Take & { title: string; size: number })[] {
  const lists = chosen.map(({ id }) => id);
  if (songs.length === 0) {
    if (lists.length === 0 && !voice) return [];
    const title = lists.length > 0 ? "Los repertorios" : "La voz guía";
    return [{ song: null, setlists: lists, voice, title, size: 0 }];
  }
  return songs.map(({ id, title, size }, index) => ({
    ...{ song: id, setlists: lists, title, size },
    voice: voice && index === 0,
  }));
}

/** Lo que pide el que las trae. Cada pedazo se pide aparte: si se corta el wifi, se sigue desde ahí. */
export type Ask =
  { type: "songs" } | ({ type: "take" } & Take) | { type: "piece"; of: string; at: number };

/** Lo que contesta el que las da. Los pedazos van aparte, en `pieceText`. */
export type Answer =
  /** No tiene la pantalla abierta: no las está dando. */
  | { type: "closed" }
  | { type: "songs"; offer: Offer }
  /** Está juntando el archivo. `part` va de 0 a 1. */
  | { type: "making"; part: number }
  | { type: "ready"; of: string; size: number }
  /** No lo pudo juntar: le falta una pista. */
  | { type: "failed" }
  /** Ya no tiene ese archivo. Hay que pedirlo de nuevo. */
  | { type: "gone" };

/** Cuánto lleva cada pedazo, en bytes. Múltiplo de tres, así en base 64 no sobra nada. */
export const PIECE = 3 * 65_536;

const MOST = 5000;
const id: Check = (value) => typeof value === "string" && /^[\w-]{1,40}$/.test(value);
const short = text(40);
const offered = shape<Offer>({
  songs: list(
    shape<OfferedSong>({
      ...{ id, title: text(300), credits: text(300) },
      ...{ size: number(0, 1e12), mark: short },
    }),
    MOST,
  ),
  setlists: list(
    shape<OfferedSetlist>({
      ...{ id, name: text(300), mark: short },
      date: (value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(String(value)),
      songs: list(shape<OfferedSetlist["songs"][number]>({ id, orders: short }), MOST),
    }),
    MOST,
  ),
  voice: short,
});
const take = shape<Take>({
  song: (value) => value === null || id(value),
  setlists: list(id, MOST),
  voice: flag,
});
const piece = shape<Omit<Extract<Ask, { type: "piece" }>, "type">>({
  of: id,
  at: whole(0, 1e12),
});

const parsed = (message: string): Record<string, unknown> | null => {
  try {
    const found = JSON.parse(message);
    return typeof found === "object" ? found : null;
  } catch {
    return null;
  }
};

/** `null` si es de la banda, y no para esto. */
export function readAsk(message: string): Ask | null {
  // Pasa por acá todo lo que manda la banda, y casi nunca es para esto.
  if (!/^\{"type":"(songs|take|piece)"/.test(message)) return null;
  const ask = parsed(message);
  if (ask?.type === "songs") return { type: "songs" };
  if (ask?.type === "take" && take(ask)) {
    const { song, setlists, voice } = ask;
    return { type: "take", song, setlists, voice };
  }
  return ask?.type === "piece" && piece(ask) ? (ask as Ask) : null;
}

export function readAnswer(message: string): Answer | null {
  const answer = parsed(message);
  switch (answer?.type) {
    case "closed":
    case "failed":
    case "gone":
      return { type: answer.type };
    case "songs":
      return offered(answer.offer) ? { type: "songs", offer: answer.offer } : null;
    case "making":
      return maybe(number(0, 1))(answer.part)
        ? { type: "making", part: Number(answer.part) }
        : null;
    case "ready":
      return id(answer.of) && whole(1, 1e12)(answer.size) ? (answer as Answer) : null;
    default:
      return null;
  }
}

export const pieceText = (of: string, at: number, content: string) => `p ${of} ${at} ${content}`;

export function readPiece(message: string): { of: string; at: number; content: string } | null {
  if (!message.startsWith("p ")) return null;
  // Son unas cien mil letras: se corta por los espacios, sin recorrerlas.
  const first = message.indexOf(" ", 2);
  const second = message.indexOf(" ", first + 1);
  if (first < 0 || second < 0) return null;
  const at = Number(message.slice(first + 1, second));
  return { of: message.slice(2, first), at, content: message.slice(second + 1) };
}

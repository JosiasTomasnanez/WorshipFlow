/** El medley que se está armando: con qué canciones y qué partes van. */

import { LONGEST } from "../song/arrangement";
import { notesOf } from "../song/key";
import { AS_RECORDED, factsIn, type Manner, sameManner } from "../song/manner";
import {
  factsOf,
  joinable,
  type Medley,
  MOST_SONGS,
  matched,
  type Piece,
  partIn,
  pieceOf,
  titled,
  trimmed,
} from "../song/medley";
import type { Recording } from "../song/recording";
import { moved } from "../song/setlist";
import { recall, remember } from "../ui/memory";

/** El que todavía no se armó. */
export const NEW = "nuevo";

export interface Draft extends Medley {
  /** El nombre que le pusieron. Sin nada, el de las canciones. */
  title: string;
}

export const EMPTY: Draft = { title: "", songs: [], pieces: [] };

/** Las canciones de este equipo, por su nombre interno. */
export type Known = ReadonlyMap<string, Recording>;

/** De una que solo tiene click no hay nada para unir. */
export const canJoin = (recording: Recording) => joinable(recording).length > 0;

/** Cómo suena una canción en el medley. */
export const soundsIn = (recording: Recording, manner: Manner) =>
  factsIn({ ...factsOf(recording), seconds: 0 }, manner);

/** El tono y el tempo de la primera: a eso se arriman las demás. El tempo, sin redondear. */
function lead({ songs }: Medley, known: Known) {
  const [first] = songs;
  const recording = first && known.get(first.id);
  if (!recording) return null;
  const { key } = soundsIn(recording, first.manner);
  return { key, tempo: factsOf(recording).tempo * first.manner.speed };
}

/** Suma canciones. La primera va como la tocan siempre, y las demás en su tono y a su tempo. */
export function withSongs(draft: Draft, ids: readonly string[], known: Known): Draft {
  const songs = [...draft.songs];
  for (const id of ids) {
    const recording = known.get(id);
    const full = songs.length >= MOST_SONGS;
    if (!recording || full || songs.some((song) => song.id === id)) continue;
    const like = lead({ songs, pieces: [] }, known);
    const manner = like ? matched(recording, like) : (recording.manner ?? AS_RECORDED);
    songs.push({ id, title: recording.title, manner });
  }
  return { ...draft, songs };
}

/** Saca una canción, con todas sus partes. */
export const withoutSong = (draft: Draft, which: number): Draft => ({
  ...draft,
  songs: draft.songs.filter((_, index) => index !== which),
  pieces: draft.pieces
    .filter(({ song }) => song !== which)
    .map((piece) => (piece.song > which ? { ...piece, song: piece.song - 1 } : piece)),
});

/** Cambia el tono o el tempo de una. Las que iban como la primera la siguen; las que eligieron a mano, no. */
export function withManner(draft: Draft, which: number, manner: Manner, known: Known): Draft {
  const change = (song: number, manner: Manner) => ({
    ...draft,
    songs: draft.songs.map((one, index) => (index === song ? { ...one, manner } : one)),
  });
  const next = change(which, manner);
  const [before, now] = [lead(draft, known), lead(next, known)];
  if (which !== 0 || !before || !now) return next;
  return {
    ...next,
    songs: next.songs.map((song, index) => {
      const recording = known.get(song.id);
      const followed = recording && sameManner(song.manner, matched(recording, before));
      return index > 0 && followed ? { ...song, manner: matched(recording, now) } : song;
    }),
  };
}

/** Las canciones que quedan en otro tono que el principio, que es el del pad. */
export function clashing({ songs, pieces }: Medley, known: Known): string[] {
  const keyOf = (song: number) => {
    const donor = songs[song];
    const recording = known.get(donor?.id ?? "");
    return donor && recording ? soundsIn(recording, donor.manner).key : "";
  };
  const first = notesOf(keyOf(pieces[0]?.song ?? 0));
  const own = [...new Set(pieces.map(({ song }) => song))];
  return own
    .filter((song) => known.has(songs[song]?.id ?? "") && notesOf(keyOf(song)) !== first)
    .map((song) => `«${songs[song]?.title}»`);
}

export const isFull = ({ pieces }: Medley) => pieces.length >= LONGEST;

export const withPart = (draft: Draft, song: number, part: number, known: Known): Draft => {
  const recording = known.get(draft.songs[song]?.id ?? "");
  if (!recording || isFull(draft)) return draft;
  return { ...draft, pieces: [...draft.pieces, pieceOf(recording, song, part)] };
};

export const withoutPiece = (draft: Draft, at: number): Draft => ({
  ...draft,
  pieces: draft.pieces.filter((_, index) => index !== at),
});

export const withMoved = (draft: Draft, from: number, to: number): Draft => ({
  ...draft,
  pieces: moved(draft.pieces, from, to),
});

/** En qué lugares del medley va cada parte de una canción, contando desde 1. */
export function placesOf({ pieces }: Medley, song: number, recording: Recording): number[][] {
  const places: number[][] = recording.parts.map(() => []);
  for (const [at, piece] of pieces.entries()) {
    if (piece.song === song) places[partIn(recording, piece)]?.push(at + 1);
  }
  return places;
}

/** El nombre con el que va a quedar. */
export const titleOf = ({ title, ...medley }: Draft) =>
  title || titled(trimmed(medley).songs.map((song) => song.title));

/** Lo que falta para poder armarlo. Vacío, nada. */
export function missing(draft: Draft, known: Known): string {
  const gone = draft.songs.find(({ id }) => !known.has(id));
  if (gone) return `«${gone.title}» no está en este equipo. Traela de nuevo, o quitala de acá.`;
  if (draft.pieces.length === 0) return "Tocá las partes de cada canción, en el orden en que van.";
  return trimmed(draft).songs.length < 2 ? "Falta sumar una parte de otra canción." : "";
}

/** Un medley ya armado, para cambiarlo. */
export function reopened(recording: Recording): Draft | null {
  const { medley, title } = recording;
  if (!medley) return null;
  // Si nunca le cambiaron el nombre, que siga saliendo de las canciones.
  const own = title === titled(medley.songs.map((song) => song.title));
  return { ...medley, title: own ? "" : title };
}

const KEY = "medley";

export const keepDraft = (id: string, draft: Draft | null) => remember(`${KEY} ${id}`, draft);

const isPiece = (piece: Partial<Piece> | null, songs: number) =>
  [piece?.song, piece?.bar, piece?.bars].every((one) => Number.isInteger(one)) &&
  (piece?.song as number) >= 0 &&
  (piece?.song as number) < songs;

/** Lo que había quedado sin armar, si sirve. */
export function draftOf(id: string): Draft | null {
  const saved = recall(`${KEY} ${id}`) as Partial<Draft> | null;
  const { title, songs, pieces } = saved ?? {};
  const whole =
    typeof title === "string" &&
    Array.isArray(songs) &&
    Array.isArray(pieces) &&
    songs.every(
      (song: Partial<Draft["songs"][number]> | null) =>
        typeof song?.id === "string" &&
        typeof song.title === "string" &&
        Number.isInteger(song.manner?.shift) &&
        typeof song.manner?.speed === "number",
    ) &&
    pieces.every((piece: Partial<Piece> | null) => isPiece(piece, songs.length));
  return whole ? (saved as Draft) : null;
}

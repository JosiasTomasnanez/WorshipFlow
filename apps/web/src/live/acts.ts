/** De un repertorio guardado, a lo que hace falta para tocarlo de corrido. */
import { Player } from "../audio/player";
import { recorded } from "../song/arrangement";
import { HYMN } from "../song/demo";
import { AS_RECORDED, type Manner, savedManner } from "../song/manner";
import { momentSong } from "../song/moment";
import type { Recording } from "../song/recording";
import type { Between, Entry, Planned } from "../song/setlist";
import { theHymn } from "./hymn";
import type { LoadDeck } from "./opened";
import { ownSong } from "./own-song";
import type { Playable } from "./playable";

/** La frecuencia de los momentos cuando no hay ninguna canción que la diga. */
const USUAL_RATE = 44_100;

/** No hay pistas que buscar: el click y el pad los hace el equipo. */
const loadNothing: LoadDeck = (context, { timeline }) =>
  Player.open({ context, timeline, files: [] });

function momentAlone(entry: Between, sampleRate: number): Playable {
  const song = momentSong(entry, sampleRate);
  const saved = { ...recorded(song), others: [] };
  return { song, saved, save: () => true, load: loadNothing, remedy: "" };
}

/** En qué tono y a qué tempo va una canción cuando nadie pide otra cosa. */
export const usualManner = (songs: readonly Recording[], id: string): Manner =>
  (id === HYMN ? savedManner(HYMN) : songs.find((song) => song.id === id)?.manner) ?? AS_RECORDED;

/** Lo que hay para tocar en cada lugar. `null` si es una canción que no está en este equipo. */
export type FindPlayables = (entries: readonly Entry[]) => readonly (Playable | null)[];

/**
 * Para cada cosa da siempre el mismo objeto: así, si agregan una canción en el medio, la que está sonando
 * sigue siendo la misma. Y si una va dos veces seguidas, no hace falta abrirla de nuevo.
 */
export function playablesIn(songs: readonly Recording[]): FindPlayables {
  const known = new Map<string, Playable | null>();
  const moments = new Map<string, Playable>();
  const find = ({ song: id, manner = usualManner(songs, id) }: Planned) => {
    const version = `${id} ${manner.shift} ${manner.speed}`;
    const before = known.get(version);
    if (before !== undefined) return before;
    const recording = songs.find((song) => song.id === id);
    const found = id === HYMN ? theHymn(manner) : recording ? ownSong(recording, manner) : null;
    known.set(version, found);
    return found;
  };
  return (entries) => {
    const list = entries.map((entry) => ("song" in entry ? find(entry) : null));
    const rates = list.map((playable) => playable?.song.timeline.sampleRate);
    // Como la canción de al lado: así salen las dos por la misma salida de audio.
    const near = (at: number) =>
      rates.slice(at).find(Boolean) ?? rates.slice(0, at).findLast(Boolean) ?? USUAL_RATE;
    return entries.map((entry, at) => {
      if (!("moment" in entry)) return list[at] ?? null;
      const moment = moments.get(entry.id) ?? momentAlone(entry, near(at));
      moments.set(entry.id, moment);
      return moment;
    });
  };
}

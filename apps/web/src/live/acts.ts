/** De un repertorio guardado, a lo que hace falta para tocarlo de corrido. */
import { Player } from "../audio/player";
import { recorded } from "../song/arrangement";
import { HYMN } from "../song/demo";
import { momentSong } from "../song/moment";
import type { Recording } from "../song/recording";
import type { Between, Entry } from "../song/setlist";
import { theHymn } from "./hymn";
import type { LoadDeck } from "./opened";
import { ownSong } from "./own-song";
import type { Playable } from "./playable";

export interface Slot {
  entry: Entry;
  /** `null` si es una canción que no está en este equipo. */
  playable: Playable | null;
}

/** La frecuencia de los momentos cuando no hay ninguna canción que la diga. */
const USUAL_RATE = 44_100;

/** No hay pistas que buscar: el click y el pad los hace el equipo. */
const loadNothing: LoadDeck = (context, { timeline }) =>
  Player.open({ context, timeline, files: [] });

function momentAlone(entry: Between, sampleRate: number): Playable {
  const song = momentSong(entry, sampleRate);
  return { song, saved: recorded(song), save: () => true, load: loadNothing, remedy: "" };
}

export function slotsOf(entries: readonly Entry[], songs: readonly Recording[]): readonly Slot[] {
  // La que va dos veces es una sola: así, si van seguidas, no hace falta abrirla de nuevo.
  const known = new Map<string, Playable | null>();
  const find = (id: string) => {
    const before = known.get(id);
    if (before !== undefined) return before;
    const recording = songs.find((song) => song.id === id);
    const found = id === HYMN ? theHymn() : recording ? ownSong(recording) : null;
    known.set(id, found);
    return found;
  };
  const list = entries.map((entry) => ("song" in entry ? find(entry.song) : null));
  const rates = list.map((playable) => playable?.song.timeline.sampleRate);
  // Como la canción de al lado: así salen las dos por la misma salida de audio.
  const near = (at: number) =>
    rates.slice(at).find(Boolean) ?? rates.slice(0, at).findLast(Boolean) ?? USUAL_RATE;
  return entries.map((entry, at) => ({
    entry,
    playable: "moment" in entry ? momentAlone(entry, near(at)) : (list[at] ?? null),
  }));
}

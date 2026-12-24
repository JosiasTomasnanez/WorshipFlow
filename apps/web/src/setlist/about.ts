/** Lo que se cuenta de cada cosa de un repertorio. */
import { type Glance, glance, type Played } from "../home/glance";
import { arrange, savedArrangement } from "../song/arrangement";
import { demoSong, HYMN, lasting } from "../song/demo";
import type { Recording } from "../song/recording";
import type { Entry } from "../song/setlist";

export interface About extends Glance {
  title: string;
  credits: string;
}

const hymn = demoSong("full");

/** Una que no termina se dibuja siempre igual de larga. */
const SHORT = 2;

function aboutHymn(): About {
  const { title, credits, key, tempo } = hymn;
  const song = arrange(hymn, savedArrangement(hymn));
  const parts = song.sections.map(
    ({ kind, bars, wave, endless }): Played => ({ kind, bars: endless ? SHORT : bars, wave }),
  );
  return { title, credits, key, tempo, seconds: lasting(song), parts, unready: null };
}

/** Todas las que pueden ir, por su nombre interno: las de este equipo, y el himno de ejemplo al final. */
export function everySong(songs: readonly Recording[]): ReadonlyMap<string, About> {
  const own = songs.map((song): [string, About] => {
    const { title, credits } = song;
    return [song.id, { title, credits, ...glance(song) }];
  });
  return new Map([...own, [HYMN, aboutHymn()]]);
}

/** Lo que dura todo lo que está en este equipo. Un momento dura lo que quieran: no se cuenta. */
export const lastingAll = (entries: readonly Entry[], songs: ReadonlyMap<string, About>) =>
  entries.reduce(
    (sum, entry) => sum + ("song" in entry ? (songs.get(entry.song)?.seconds ?? 0) : 0),
    0,
  );

export const songCount = (entries: readonly Entry[]) => {
  const count = entries.filter((entry) => "song" in entry).length;
  return count === 1 ? "1 canción" : `${count} canciones`;
};

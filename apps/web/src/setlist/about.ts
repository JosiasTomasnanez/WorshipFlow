/** Lo que se cuenta de cada cosa de un repertorio. */
import { type Form, formsOf, type Glance, glance } from "../home/glance";
import { savedArrangements } from "../song/arrangements";
import { demoSong, HYMN } from "../song/demo";
import { factsIn, savedManner } from "../song/manner";
import type { Recording } from "../song/recording";
import type { Entry } from "../song/setlist";

export interface About extends Glance {
  title: string;
  credits: string;
}

const hymn = demoSong("full");

function aboutHymn(): About {
  const { title, credits, key, tempo } = hymn;
  const forms = formsOf(hymn, savedArrangements(hymn));
  const [{ parts, seconds }] = forms;
  const recorded = { key, tempo, seconds };
  const manner = savedManner(HYMN);
  return {
    ...{ title, credits, recorded, manner, parts, forms, unready: null, themes: [] },
    ...factsIn(recorded, manner),
  };
}

/** Todas las que pueden ir, por su nombre interno: las de este equipo, y el himno de ejemplo al final. */
export function everySong(songs: readonly Recording[]): ReadonlyMap<string, About> {
  const own = songs.map((song): [string, About] => {
    const { title, credits } = song;
    return [song.id, { title, credits, ...glance(song) }];
  });
  return new Map([...own, [HYMN, aboutHymn()]]);
}

/** Cómo va una canción en un repertorio. */
export interface AboutEntry extends About {
  /** En qué orden. */
  form: Form;
}

/** Una canción del repertorio, en el tono, al tempo y en el orden en que va ahí. Nada, si no está en este equipo. */
export function aboutEntry(
  entry: Entry,
  songs: ReadonlyMap<string, About>,
): AboutEntry | undefined {
  const about = "song" in entry ? songs.get(entry.song) : undefined;
  if (!about || !("song" in entry)) return undefined;
  const { manner = about.manner, order } = entry;
  // Si lo borraron, va como siempre.
  const form = about.forms.find(({ id }) => id === order) ?? about.forms[0];
  const { parts, seconds } = form;
  const recorded = { ...about.recorded, seconds };
  return { ...about, ...{ recorded, manner, parts, form }, ...factsIn(recorded, manner) };
}

/** Lo que dura todo lo que está en este equipo. Un momento dura lo que quieran: no se cuenta. */
export const lastingAll = (entries: readonly Entry[], songs: ReadonlyMap<string, About>) =>
  entries.reduce((sum, entry) => sum + (aboutEntry(entry, songs)?.seconds ?? 0), 0);

export const songCount = (entries: readonly Entry[]) => {
  const count = entries.filter((entry) => "song" in entry).length;
  return count === 1 ? "1 canción" : `${count} canciones`;
};

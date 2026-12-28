/** La copia de todo: qué falta guardar desde la última vez, y cómo se reparte en archivos. */
import { crc32 } from "../audio/crc";
import { sizeOf } from "../audio/storage";
import type { Recording } from "../song/recording";
import { MOST, type Setlist } from "../song/setlist";
import { recall, remember } from "../ui/memory";
import type { CopiedWord, Own } from "./format";
import { ownOf } from "./make-copy";

/**
 * Cuánto lleva cada archivo, en bytes. Entra en un pendrive y en cualquier mensajero, y si uno se corta no hay que
 * empezar todo de nuevo. Una canción que pesa más que esto va sola.
 */
const PIECE = 1_000_000_000;

const NOTES = "respaldo";

/** Lo que ya está en alguna copia, y cómo era. */
export interface Noted {
  /** Cuándo fue la última, en milisegundos desde 1970. */
  when: number;
  songs: Readonly<Record<string, string>>;
  /** Los repertorios y la voz guía, que van juntos. */
  rest: string;
}

const isText = (value: unknown): value is string => typeof value === "string";

/** `null` es que nunca se hizo ninguna. */
export function noted(): Noted | null {
  const { when, songs, rest } = (recall(NOTES) ?? {}) as Partial<Noted>;
  if (typeof when !== "number" || !isText(rest)) return null;
  const known = Object.entries(songs ?? {}).filter(([, mark]) => isText(mark));
  return { when, songs: Object.fromEntries(known), rest };
}

/** Un número corto que cambia si cambia cualquier cosa. */
export const mark = (value: unknown) =>
  crc32(new TextEncoder().encode(JSON.stringify(value))).toString(36);

/** Cómo está una canción. El nombre de sus archivos en este equipo no importa. */
export const markOf = (recording: Recording, own: Own) =>
  mark([{ ...recording, tracks: recording.tracks.map(({ file, ...track }) => track) }, own]);

export const markOfRest = (setlists: readonly Setlist[], voice: readonly CopiedWord[]) =>
  mark([setlists, voice]);

/** `new`: no está en ninguna copia. `changed`: está, pero le tocaron algo después. */
export type Standing = "new" | "changed" | "kept";

export interface Listed {
  id: string;
  title: string;
  credits: string;
  /** Lo que ocupan sus pistas, en bytes. */
  size: number;
  mark: string;
  standing: Standing;
}

const against = (now: string, before: string | undefined): Standing =>
  before === undefined ? "new" : before === now ? "kept" : "changed";

/** Todas las canciones, con las que faltan guardar adelante. */
export async function survey(
  songs: readonly Recording[],
  before: Noted | null,
): Promise<readonly Listed[]> {
  const listed = await Promise.all(
    songs.map(async (song): Promise<Listed> => {
      const { id, title, credits, tracks } = song;
      const sizes = await Promise.all(tracks.map(({ file }) => sizeOf(file)));
      const now = markOf(song, ownOf(id));
      return {
        ...{ id, title, credits, mark: now },
        size: sizes.reduce((sum, size) => sum + size, 0),
        standing: against(now, before?.songs[id]),
      };
    }),
  );
  return [
    ...listed.filter(({ standing }) => standing !== "kept"),
    ...listed.filter(({ standing }) => standing === "kept"),
  ];
}

/** En qué archivo va cada una. Siempre hay por lo menos uno: los repertorios también son para guardar. */
export function split<T extends { size: number }>(songs: readonly T[], piece = PIECE): T[][] {
  const pieces: T[][] = [[]];
  let weight = 0;
  for (const song of songs) {
    let last = pieces.at(-1) as T[];
    if (last.length > 0 && (weight + song.size > piece || last.length === MOST)) {
      last = [];
      pieces.push(last);
      weight = 0;
    }
    last.push(song);
    weight += song.size;
  }
  return pieces;
}

/** Ya están afuera del equipo. Se anota archivo por archivo: si dejan por la mitad, la próxima sigue desde ahí. */
export function noteSaved(songs: readonly Pick<Listed, "id" | "mark">[], rest: string, now: Date) {
  const before = noted()?.songs ?? {};
  const marks = Object.fromEntries(songs.map(({ id, mark }) => [id, mark]));
  remember(NOTES, { when: now.getTime(), songs: { ...before, ...marks }, rest } satisfies Noted);
}

const dayText = new Intl.DateTimeFormat("es", { day: "numeric", month: "long" });

/** Cómo están las cosas, en una frase. */
export function standingText(
  songs: readonly Pick<Listed, "standing">[],
  before: Noted | null,
  restChanged: boolean,
): string {
  if (!before) return "Todavía no guardaste ninguna.";
  const last = `La última es del ${dayText.format(before.when)}.`;
  const count = (which: Standing) => songs.filter(({ standing }) => standing === which).length;
  const [fresh, changed] = [count("new"), count("changed")];
  const news = [
    fresh > 0 && (fresh === 1 ? "hay una canción nueva" : `hay ${fresh} canciones nuevas`),
    changed > 0 && (changed === 1 ? "cambió una" : `cambiaron ${changed}`),
    fresh + changed === 0 && restChanged && "cambiaron los repertorios o la voz guía",
  ].filter(Boolean);
  return news.length === 0
    ? `${last} Está todo guardado.`
    : `${last} Desde entonces ${news.join(" y ")}.`;
}
